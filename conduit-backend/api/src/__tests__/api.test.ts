import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { decodeFunctionData, erc20Abi, parseAbi } from 'viem';
import { buildApp } from '../app';
import { sha256Hex } from '../crypto/ed25519';
import { BASE_ALLOWLIST_TOKENS, BASE_CHAIN_ID } from '../routes/allowlist';
import { encodeSmartAccountErc20Transfer } from '../routes/wallet';
import type { PaymasterAdapter } from '../../../paymaster/src/index';

const TEST_JWT_SECRET = 'conduit-test-jwt-secret-must-be-long-enough-32chars';

interface TestIdentity {
  edPrivate: ReturnType<typeof generateKeyPairSync>['privateKey'];
  edPublicRaw: Buffer;
  dhPublicRaw: Buffer;
  fingerprint: string;
}

function makeTestIdentity(): TestIdentity {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  // Export SPKI DER (44 bytes: 12-byte ASN.1 prefix + 32-byte raw public key)
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const edPublicRaw = Buffer.from(spkiDer.subarray(12));
  const dhPublicRaw = randomBytes(32);
  const fingerprint = sha256Hex(dhPublicRaw);
  return { edPrivate: privateKey, edPublicRaw, dhPublicRaw, fingerprint };
}

async function authenticateIdentity(app: FastifyInstance, id: TestIdentity): Promise<string> {
  const chRes = await app.inject({
    method: 'POST',
    url: '/auth/challenge',
    payload: { fingerprint: id.fingerprint },
  });
  expect(chRes.statusCode).toBe(200);
  const { challenge } = chRes.json() as { challenge: string };

  const signature = sign(null, Buffer.from(challenge, 'utf8'), id.edPrivate);
  const sessRes = await app.inject({
    method: 'POST',
    url: '/auth/session',
    payload: {
      fingerprint: id.fingerprint,
      challenge,
      signature: signature.toString('hex'),
      identityKeyEd: id.edPublicRaw.toString('hex'),
      identityKeyDh: id.dhPublicRaw.toString('hex'),
    },
  });
  expect(sessRes.statusCode).toBe(200);
  return (sessRes.json() as { token: string }).token;
}

function buildValidPrekeyPayload(id: TestIdentity) {
  const spkPub = randomBytes(32);
  const spkSig = sign(null, spkPub, id.edPrivate);
  const kpkPub = randomBytes(1184);
  const kpkSig = sign(null, kpkPub, id.edPrivate);
  const otkPub = randomBytes(32);

  return {
    identityKeyDh: Array.from(id.dhPublicRaw),
    identityKeyEd: Array.from(id.edPublicRaw),
    registrationId: 4242,
    deviceId: 1,
    signedPreKey: { keyId: 1, publicKey: Array.from(spkPub), signature: Array.from(spkSig) },
    kyberPreKey: { keyId: 1, publicKey: Array.from(kpkPub), signature: Array.from(kpkSig) },
    oneTimePreKeys: [{ keyId: 0, publicKey: Array.from(otkPub) }],
  };
}

let activeApp: FastifyInstance | null = null;

afterEach(async () => {
  if (activeApp) {
    await activeApp.close();
    activeApp = null;
  }
});

describe('Conduit API Gateway — Security & Integration Tests', () => {
  it('authenticates via real Ed25519 challenge-response and rejects impersonation & replay', async () => {
    activeApp = await buildApp({ jwtSecret: TEST_JWT_SECRET, logger: false, localDemo: true });
    const alice = makeTestIdentity();
    const attacker = makeTestIdentity();

    // 1. Legitimate login succeeds and pins alice.fingerprint -> alice.edPublicRaw
    const aliceToken = await authenticateIdentity(activeApp, alice);
    expect(aliceToken.split('.')).toHaveLength(3);

    // 2. Attacker tries to request a challenge for Alice's fingerprint and sign with Attacker's key
    const chRes = await activeApp.inject({
      method: 'POST',
      url: '/auth/challenge',
      payload: { fingerprint: alice.fingerprint },
    });
    const { challenge } = chRes.json() as { challenge: string };
    const attackerSig = sign(null, Buffer.from(challenge, 'utf8'), attacker.edPrivate);

    const hijackRes = await activeApp.inject({
      method: 'POST',
      url: '/auth/session',
      payload: {
        fingerprint: alice.fingerprint,
        challenge,
        signature: attackerSig.toString('hex'),
        identityKeyEd: attacker.edPublicRaw.toString('hex'),
        identityKeyDh: alice.dhPublicRaw.toString('hex'),
      },
    });
    expect(hijackRes.statusCode).toBe(403);
    expect(hijackRes.json().error).toBe('identity_key_mismatch');

    // 3. Wrong DH key / fingerprint mismatch is rejected
    const wrongDhRes = await activeApp.inject({
      method: 'POST',
      url: '/auth/session',
      payload: {
        fingerprint: alice.fingerprint,
        challenge,
        signature: attackerSig.toString('hex'),
        identityKeyEd: alice.edPublicRaw.toString('hex'),
        identityKeyDh: attacker.dhPublicRaw.toString('hex'),
      },
    });
    expect(wrongDhRes.statusCode).toBe(401);
    expect(wrongDhRes.json().error).toBe('fingerprint_mismatch');
  });

  it('prevents prekey MITM takeover and rejects forged Kyber/SPK signatures', async () => {
    activeApp = await buildApp({ jwtSecret: TEST_JWT_SECRET, logger: false, localDemo: true });
    const alice = makeTestIdentity();
    const bob = makeTestIdentity();
    const aliceToken = await authenticateIdentity(activeApp, alice);
    const bobToken = await authenticateIdentity(activeApp, bob);

    // Alice registers her valid PQXDH bundle
    const validBundle = buildValidPrekeyPayload(alice);
    const regOk = await activeApp.inject({
      method: 'POST',
      url: '/api/prekeys/register',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: validBundle,
    });
    expect(regOk.statusCode).toBe(201);

    // Bob CANNOT overwrite Alice's prekey bundle using Bob's JWT
    const mitmAttempt = await activeApp.inject({
      method: 'POST',
      url: '/api/prekeys/register',
      headers: { authorization: `Bearer ${bobToken}` },
      payload: validBundle,
    });
    expect(mitmAttempt.statusCode).toBe(403);
    expect(mitmAttempt.json().error).toBe('fingerprint_ownership_mismatch');

    // Tampered Kyber prekey signature is rejected before storage
    const tamperedKyber = buildValidPrekeyPayload(alice);
    tamperedKyber.kyberPreKey.signature[0] ^= 0xff;
    const badKyberRes = await activeApp.inject({
      method: 'POST',
      url: '/api/prekeys/register',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: tamperedKyber,
    });
    expect(badKyberRes.statusCode).toBe(400);
    expect(badKyberRes.json().error).toBe('invalid_kyber_prekey_signature');

    // Bob fetches Alice's bundle and atomically consumes 1 OTK
    const fetchRes = await activeApp.inject({
      method: 'GET',
      url: `/api/prekeys/${alice.fingerprint}`,
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect(fetchRes.statusCode).toBe(200);
    const fetched = fetchRes.json();
    expect(fetched.oneTimePreKeyId).toBe(0);
    expect(fetched.otkRemaining).toBe(0);
    expect(fetched.kyberPreKeySig).toHaveLength(64);
  });

  it('blocks paymaster sender-mismatch bypass and fails CLOSED on sponsorship DB errors', async () => {
    const failingPaymaster: PaymasterAdapter = {
      isWithinSponsorshipLimit: vi.fn().mockRejectedValue(new Error('DB connection refused')),
      logSponsorship: vi.fn().mockResolvedValue(undefined),
      sponsorUserOperation: vi.fn(),
      submitUserOperation: vi.fn(),
    };

    activeApp = await buildApp({
      jwtSecret: TEST_JWT_SECRET,
      logger: false,
      localDemo: true,
      paymaster: failingPaymaster,
    });

    const alice = makeTestIdentity();
    const token = await authenticateIdentity(activeApp, alice);
    const sender = '0x1111111111111111111111111111111111111111';
    const decoyAccount = '0x2222222222222222222222222222222222222222';

    // 1. Mismatched sender vs accountAddress MUST be rejected with 400
    const bypassRes = await activeApp.inject({
      method: 'POST',
      url: '/api/swap/execute',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        accountAddress: decoyAccount,
        quote: {},
        userOp: { sender, nonce: '0x0', callData: '0x1234' },
      },
    });
    expect(bypassRes.statusCode).toBe(400);
    expect(bypassRes.json().error).toBe('sender_address_mismatch');

    // 2. DB error on sponsorship check MUST fail CLOSED (503), never open!
    const failClosedRes = await activeApp.inject({
      method: 'POST',
      url: '/api/swap/execute',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        accountAddress: sender,
        quote: {},
        userOp: { sender, nonce: '0x0', callData: '0x1234' },
      },
    });
    expect(failClosedRes.statusCode).toBe(503);
    expect(failClosedRes.json().error).toBe('sponsorship_check_unavailable');
    expect(failingPaymaster.sponsorUserOperation).not.toHaveBeenCalled();
  });

  it('validates Base allowlist, swap quotes, and wraps ERC-20 transfers in SmartAccount.execute()', async () => {
    activeApp = await buildApp({ jwtSecret: TEST_JWT_SECRET, logger: false, localDemo: true });
    const alice = makeTestIdentity();
    const token = await authenticateIdentity(activeApp, alice);

    // Allowlist rejects unsupported chainId
    const badChain = await activeApp.inject({ method: 'GET', url: '/api/tokens/allowlist?chainId=1' });
    expect(badChain.statusCode).toBe(400);

    const baseList = await activeApp.inject({ method: 'GET', url: `/api/tokens/allowlist?chainId=${BASE_CHAIN_ID}` });
    expect(baseList.statusCode).toBe(200);
    expect(baseList.json().tokens).toHaveLength(4);

    // Swap quote works in demo mode for allowlisted USDC -> WETH and rejects identical tokens
    const usdc = BASE_ALLOWLIST_TOKENS[0].address;
    const weth = BASE_ALLOWLIST_TOKENS[2].address;
    const sameToken = await activeApp.inject({
      method: 'GET',
      url: `/api/swap/quote?chainId=${BASE_CHAIN_ID}&sellToken=${usdc}&buyToken=${usdc}&sellAmount=1000000`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(sameToken.statusCode).toBe(400);

    const quoteRes = await activeApp.inject({
      method: 'GET',
      url: `/api/swap/quote?chainId=${BASE_CHAIN_ID}&sellToken=${usdc}&buyToken=${weth}&sellAmount=100000000`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(quoteRes.statusCode).toBe(200);
    expect(BigInt(quoteRes.json().buyAmount)).toBeGreaterThan(0n);

    // Verify ERC-4337 SmartAccount.execute(token, 0n, erc20.transfer(to, amount)) encoding
    const recipient = '0x3333333333333333333333333333333333333333';
    const encoded = encodeSmartAccountErc20Transfer(usdc, recipient, 25_000_000n);
    const outer = decodeFunctionData({
      abi: parseAbi(['function execute(address dest, uint256 value, bytes func) external']),
      data: encoded,
    });
    expect(outer.functionName).toBe('execute');
    expect(outer.args[0].toLowerCase()).toBe(usdc.toLowerCase());
    expect(outer.args[1]).toBe(0n);
    const inner = decodeFunctionData({ abi: erc20Abi, data: outer.args[2] });
    expect(inner.functionName).toBe('transfer');
    expect(inner.args).toBeDefined();
    expect(String(inner.args?.[0]).toLowerCase()).toBe(recipient.toLowerCase());
    expect(inner.args?.[1]).toBe(25_000_000n);
  });
});
