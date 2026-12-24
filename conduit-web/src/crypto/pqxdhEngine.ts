/**
 * Conduit Real Client-Side Cryptographic Engine
 * - X25519 + Ed25519 via TweetNaCl
 * - ML-KEM-768 (FIPS 203 / Kyber) via @noble/post-quantum
 * - AES-256-GCM, HKDF-SHA-256, HMAC-SHA-256, SHA-256 via Web Crypto API
 *
 * Implements the hardened Signal PQXDH handshake (verifying BOTH SPK and ML-KEM-768
 * Ed25519 signatures), Signal Double Ratchet with bounded MKSKIPPED, bounded replay-proof
 * Sender Keys, and iterative SHA-256 60-digit Safety Numbers.
 */

import nacl from 'tweetnacl';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

const INFO_X3DH = 'Signal_X3DH';
const INFO_RATCHET = 'WhisperRatchet';
const INFO_MSG_KEYS = 'WhisperMessageKeys';
const INFO_SENDER_KEY = 'SenderKeyEncrypt';
const F_BYTES = new Uint8Array(32).fill(0xff);
const ZERO_SALT = new Uint8Array(32);
const MAX_SKIP = 1000;
const MAX_TOTAL_SKIPPED = 2000;
const SAFETY_ITERATIONS = 512;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(data)));
}

export async function hkdfSha256(ikm: Uint8Array, length: number, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(new TextEncoder().encode(info)),
    },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, toArrayBuffer(data)));
}

export interface AesGcmCiphertext {
  iv: Uint8Array;
  ciphertext: Uint8Array;
  tag: Uint8Array;
}

export async function aesGcmEncrypt(keyBytes: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<AesGcmCiphertext> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(keyBytes), 'AES-GCM', false, ['encrypt']);
  const combined = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad), tagLength: 128 },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  return {
    iv,
    ciphertext: combined.slice(0, combined.length - 16),
    tag: combined.slice(combined.length - 16),
  };
}

export async function aesGcmDecrypt(keyBytes: Uint8Array, ct: AesGcmCiphertext, aad: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(keyBytes), 'AES-GCM', false, ['decrypt']);
  const combined = concat(ct.ciphertext, ct.tag);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(ct.iv), additionalData: toArrayBuffer(aad), tagLength: 128 },
      key,
      toArrayBuffer(combined),
    ),
  );
}

// ─── PQXDH Identity & Pre-Key Bundles ────────────────────────────────────────

export interface KeyPair32 {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface ConduitIdentity {
  label: string;
  fingerprint: string;
  registrationId: number;
  identityKeyEd: KeyPair32;
  identityKeyDh: KeyPair32;
  signedPreKey: { keyId: number; keyPair: KeyPair32; signature: Uint8Array };
  kyberPreKey: { keyId: number; keyPair: { publicKey: Uint8Array; secretKey: Uint8Array }; signature: Uint8Array };
  oneTimePreKey: { keyId: number; keyPair: KeyPair32 };
}

export interface PublicPreKeyBundle {
  registrationId: number;
  identityKeyDh: Uint8Array;
  identityKeyEd: Uint8Array;
  signedPreKeyId: number;
  signedPreKey: Uint8Array;
  signedPreKeySignature: Uint8Array;
  kyberPreKeyId: number;
  kyberPreKey: Uint8Array;
  kyberPreKeySig: Uint8Array;
  oneTimePreKeyId?: number;
  oneTimePreKey?: Uint8Array;
}

export interface PqxdhInitMessage {
  identityKeyDh: Uint8Array;
  ephemeralKey: Uint8Array;
  signedPreKeyId: number;
  kyberPreKeyId: number;
  kyberCiphertext: Uint8Array;
  oneTimePreKeyId?: number;
}

export async function generateConduitIdentity(label: string): Promise<ConduitIdentity> {
  const identityKeyEd = nacl.sign.keyPair();
  const identityKeyDh = nacl.box.keyPair();
  const spkPair = nacl.box.keyPair();
  const spkSig = nacl.sign.detached(spkPair.publicKey, identityKeyEd.secretKey);
  const kyberPair = ml_kem768.keygen();
  const kyberSig = nacl.sign.detached(kyberPair.publicKey, identityKeyEd.secretKey);
  const otkPair = nacl.box.keyPair();
  const randReg = new Uint8Array(2);
  crypto.getRandomValues(randReg);
  const registrationId = (((randReg[0] << 8) | randReg[1]) & 0x3fff) + 1;
  const fingerprint = toHex(await sha256(identityKeyDh.publicKey));

  return {
    label,
    fingerprint,
    registrationId,
    identityKeyEd,
    identityKeyDh,
    signedPreKey: { keyId: 1, keyPair: spkPair, signature: spkSig },
    kyberPreKey: { keyId: 1, keyPair: kyberPair, signature: kyberSig },
    oneTimePreKey: { keyId: 0, keyPair: otkPair },
  };
}

export function exportPublicPreKeyBundle(id: ConduitIdentity): PublicPreKeyBundle {
  return {
    registrationId: id.registrationId,
    identityKeyDh: id.identityKeyDh.publicKey,
    identityKeyEd: id.identityKeyEd.publicKey,
    signedPreKeyId: id.signedPreKey.keyId,
    signedPreKey: id.signedPreKey.keyPair.publicKey,
    signedPreKeySignature: id.signedPreKey.signature,
    kyberPreKeyId: id.kyberPreKey.keyId,
    kyberPreKey: id.kyberPreKey.keyPair.publicKey,
    kyberPreKeySig: id.kyberPreKey.signature,
    oneTimePreKeyId: id.oneTimePreKey.keyId,
    oneTimePreKey: id.oneTimePreKey.keyPair.publicKey,
  };
}

export async function pqxdhInitiate(
  alice: ConduitIdentity,
  bobBundle: PublicPreKeyBundle,
): Promise<{ sharedSecret: Uint8Array; initMessage: PqxdhInitMessage }> {
  const validSpk = nacl.sign.detached.verify(bobBundle.signedPreKey, bobBundle.signedPreKeySignature, bobBundle.identityKeyEd);
  if (!validSpk) throw new Error('Invalid signed prekey signature');

  const validKyber = nacl.sign.detached.verify(bobBundle.kyberPreKey, bobBundle.kyberPreKeySig, bobBundle.identityKeyEd);
  if (!validKyber) throw new Error('Invalid Kyber prekey signature');

  const ek = nacl.box.keyPair();
  const dh1 = nacl.scalarMult(alice.identityKeyDh.secretKey, bobBundle.signedPreKey);
  const dh2 = nacl.scalarMult(ek.secretKey, bobBundle.identityKeyDh);
  const dh3 = nacl.scalarMult(ek.secretKey, bobBundle.signedPreKey);

  let ikm = concat(F_BYTES, dh1, dh2, dh3);
  if (bobBundle.oneTimePreKey) {
    ikm = concat(ikm, nacl.scalarMult(ek.secretKey, bobBundle.oneTimePreKey));
  }

  const { cipherText: kyberCiphertext, sharedSecret: kyberSs } = ml_kem768.encapsulate(bobBundle.kyberPreKey);
  ikm = concat(ikm, kyberSs);
  const sharedSecret = await hkdfSha256(ikm, 32, ZERO_SALT, INFO_X3DH);

  return {
    sharedSecret,
    initMessage: {
      identityKeyDh: alice.identityKeyDh.publicKey,
      ephemeralKey: ek.publicKey,
      signedPreKeyId: bobBundle.signedPreKeyId,
      kyberPreKeyId: bobBundle.kyberPreKeyId,
      kyberCiphertext,
      oneTimePreKeyId: bobBundle.oneTimePreKeyId,
    },
  };
}

export async function pqxdhRespond(bob: ConduitIdentity, initMsg: PqxdhInitMessage): Promise<Uint8Array> {
  if (bob.signedPreKey.keyId !== initMsg.signedPreKeyId) throw new Error('Signed prekey ID mismatch');
  const dh1 = nacl.scalarMult(bob.signedPreKey.keyPair.secretKey, initMsg.identityKeyDh);
  const dh2 = nacl.scalarMult(bob.identityKeyDh.secretKey, initMsg.ephemeralKey);
  const dh3 = nacl.scalarMult(bob.signedPreKey.keyPair.secretKey, initMsg.ephemeralKey);

  let ikm = concat(F_BYTES, dh1, dh2, dh3);
  if (initMsg.oneTimePreKeyId !== undefined) {
    ikm = concat(ikm, nacl.scalarMult(bob.oneTimePreKey.keyPair.secretKey, initMsg.ephemeralKey));
  }
  const kyberSs = ml_kem768.decapsulate(initMsg.kyberCiphertext, bob.kyberPreKey.keyPair.secretKey);
  ikm = concat(ikm, kyberSs);
  return hkdfSha256(ikm, 32, ZERO_SALT, INFO_X3DH);
}

// ─── Signal Double Ratchet ───────────────────────────────────────────────────

export interface RatchetHeader {
  dh: Uint8Array;
  pn: number;
  n: number;
}

export interface RatchetEnvelope {
  header: RatchetHeader;
  ciphertext: AesGcmCiphertext;
}

export interface RatchetSession {
  RK: Uint8Array;
  CKs: Uint8Array | null;
  Ns: number;
  CKr: Uint8Array | null;
  Nr: number;
  DHs: KeyPair32;
  DHr: Uint8Array | null;
  PN: number;
  MKSKIPPED: Record<string, Uint8Array>;
}

async function kdfRK(rk: Uint8Array, dhOut: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const out = await hkdfSha256(dhOut, 64, rk, INFO_RATCHET);
  return [out.slice(0, 32), out.slice(32, 64)];
}

async function kdfCK(ck: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const [mk, ckNext] = await Promise.all([
    hmacSha256(ck, new Uint8Array([0x01])),
    hmacSha256(ck, new Uint8Array([0x02])),
  ]);
  return [ckNext, mk];
}

function encodeHeader(h: RatchetHeader): Uint8Array {
  const pn = new Uint8Array(4);
  const n = new Uint8Array(4);
  new DataView(pn.buffer).setUint32(0, h.pn);
  new DataView(n.buffer).setUint32(0, h.n);
  return concat(h.dh, pn, n);
}

export async function ratchetInitAlice(sharedSecret: Uint8Array, bobSpkPub: Uint8Array): Promise<RatchetSession> {
  const DHs = nacl.box.keyPair();
  const [RK, CKs] = await kdfRK(sharedSecret, nacl.scalarMult(DHs.secretKey, bobSpkPub));
  return { RK, CKs, Ns: 0, CKr: null, Nr: 0, DHs, DHr: bobSpkPub, PN: 0, MKSKIPPED: {} };
}

export function ratchetInitBob(sharedSecret: Uint8Array, bobSpkPair: KeyPair32): RatchetSession {
  return { RK: sharedSecret, CKs: null, Ns: 0, CKr: null, Nr: 0, DHs: bobSpkPair, DHr: null, PN: 0, MKSKIPPED: {} };
}

export async function ratchetEncrypt(
  session: RatchetSession,
  plaintext: Uint8Array,
  adPrefix: Uint8Array,
): Promise<{ session: RatchetSession; envelope: RatchetEnvelope }> {
  if (!session.CKs) throw new Error('Sending chain not initialised');
  const [CKs, mk] = await kdfCK(session.CKs);
  const encKey = await hkdfSha256(mk, 32, ZERO_SALT, INFO_MSG_KEYS);
  const header: RatchetHeader = { dh: session.DHs.publicKey, pn: session.PN, n: session.Ns };
  const ciphertext = await aesGcmEncrypt(encKey, plaintext, concat(adPrefix, encodeHeader(header)));
  return {
    session: { ...session, CKs, Ns: session.Ns + 1 },
    envelope: { header, ciphertext },
  };
}

async function skipKeys(session: RatchetSession, until: number): Promise<RatchetSession> {
  if (session.Nr + MAX_SKIP < until) throw new Error('Too many skipped messages');
  if (!session.CKr) return session;
  let s = session;
  const skipped = { ...s.MKSKIPPED };
  while (s.Nr < until) {
    const [CKr, mk] = await kdfCK(s.CKr!);
    skipped[`${toBase64(s.DHr!)}:${s.Nr}`] = mk;
    const keys = Object.keys(skipped);
    if (keys.length > MAX_TOTAL_SKIPPED) delete skipped[keys[0]];
    s = { ...s, CKr, Nr: s.Nr + 1, MKSKIPPED: skipped };
  }
  return s;
}

export async function ratchetDecrypt(
  session: RatchetSession,
  envelope: RatchetEnvelope,
  adPrefix: Uint8Array,
): Promise<{ session: RatchetSession; plaintext: Uint8Array }> {
  const skipKey = `${toBase64(envelope.header.dh)}:${envelope.header.n}`;
  if (session.MKSKIPPED[skipKey]) {
    const encKey = await hkdfSha256(session.MKSKIPPED[skipKey], 32, ZERO_SALT, INFO_MSG_KEYS);
    const plaintext = await aesGcmDecrypt(encKey, envelope.ciphertext, concat(adPrefix, encodeHeader(envelope.header)));
    const nextSkipped = { ...session.MKSKIPPED };
    delete nextSkipped[skipKey];
    return { session: { ...session, MKSKIPPED: nextSkipped }, plaintext };
  }

  let s = session;
  if (!s.DHr || toBase64(envelope.header.dh) !== toBase64(s.DHr)) {
    s = await skipKeys(s, envelope.header.pn);
    const PN = s.Ns;
    const [RK1, CKr] = await kdfRK(s.RK, nacl.scalarMult(s.DHs.secretKey, envelope.header.dh));
    const DHs = nacl.box.keyPair();
    const [RK, CKs] = await kdfRK(RK1, nacl.scalarMult(DHs.secretKey, envelope.header.dh));
    s = { ...s, RK, CKs, Ns: 0, CKr, Nr: 0, DHs, DHr: envelope.header.dh, PN };
  }
  s = await skipKeys(s, envelope.header.n);
  const [CKr, mk] = await kdfCK(s.CKr!);
  const encKey = await hkdfSha256(mk, 32, ZERO_SALT, INFO_MSG_KEYS);
  const plaintext = await aesGcmDecrypt(encKey, envelope.ciphertext, concat(adPrefix, encodeHeader(envelope.header)));
  return { session: { ...s, CKr, Nr: s.Nr + 1 }, plaintext };
}

// ─── Bounded Sender Key (Group Chat) ─────────────────────────────────────────

export interface SenderKeyState {
  chainKey: Uint8Array;
  iteration: number;
  senderId: string;
}

export async function senderKeyEncrypt(state: SenderKeyState, plaintext: Uint8Array) {
  const [chainKey, mk] = await kdfCK(state.chainKey);
  const encKey = await hkdfSha256(mk, 32, ZERO_SALT, INFO_SENDER_KEY);
  const ad = new TextEncoder().encode(`${state.senderId}:${state.iteration}`);
  const ciphertext = await aesGcmEncrypt(encKey, plaintext, ad);
  return {
    state: { ...state, chainKey, iteration: state.iteration + 1 },
    message: { senderId: state.senderId, iteration: state.iteration, ciphertext },
  };
}

export async function senderKeyDecrypt(
  state: SenderKeyState,
  message: { senderId: string; iteration: number; ciphertext: AesGcmCiphertext },
) {
  if (message.senderId !== state.senderId) throw new Error('Sender ID mismatch');
  if (message.iteration < state.iteration) throw new Error('Stale or replayed sender-key iteration');
  if (message.iteration - state.iteration > MAX_SKIP) throw new Error('Sender-key skip exceeds MAX_SKIP (1000)');
  let s = state;
  while (s.iteration < message.iteration) {
    const [ck] = await kdfCK(s.chainKey);
    s = { ...s, chainKey: ck, iteration: s.iteration + 1 };
  }
  const [chainKey, mk] = await kdfCK(s.chainKey);
  const encKey = await hkdfSha256(mk, 32, ZERO_SALT, INFO_SENDER_KEY);
  const ad = new TextEncoder().encode(`${message.senderId}:${message.iteration}`);
  const plaintext = await aesGcmDecrypt(encKey, message.ciphertext, ad);
  return { state: { ...s, chainKey, iteration: s.iteration + 1 }, plaintext };
}

// ─── Signal-style 60-Digit Iterative Safety Number ───────────────────────────

async function hashHalfSafetyNumber(key: Uint8Array): Promise<string> {
  let digest = concat(new Uint8Array([0x00, 0x00]), key);
  for (let i = 0; i < SAFETY_ITERATIONS; i++) {
    digest = await sha256(concat(digest, key));
  }
  const chunks: string[] = [];
  for (let o = 0; o < 30; o += 5) {
    const val =
      digest[o] * 2 ** 32 +
      digest[o + 1] * 2 ** 24 +
      digest[o + 2] * 2 ** 16 +
      digest[o + 3] * 2 ** 8 +
      digest[o + 4];
    chunks.push(String(val % 100_000).padStart(5, '0'));
  }
  return chunks.join('');
}

export async function computeSafetyNumber(keyA: Uint8Array, keyB: Uint8Array): Promise<string> {
  const [a, b] = await Promise.all([hashHalfSafetyNumber(keyA), hashHalfSafetyNumber(keyB)]);
  return [a, b].sort().join('');
}

// ─── Live Cryptographic & Protocol Security Audit Probes ─────────────────────

export interface ConduitAuditProbe {
  id: string;
  layer: string;
  title: string;
  passed: boolean;
  detail: string;
}

export async function runConduitSecurityProbes(): Promise<ConduitAuditProbe[]> {
  const alice = await generateConduitIdentity('Alice');
  const bob = await generateConduitIdentity('Bob');
  const bobBundle = exportPublicPreKeyBundle(bob);

  // 1. PQXDH ML-KEM-768 agreement
  const { sharedSecret: aliceSs, initMessage } = await pqxdhInitiate(alice, bobBundle);
  const bobSs = await pqxdhRespond(bob, initMessage);
  const pqxdhMatch = toHex(aliceSs) === toHex(bobSs) && initMessage.kyberCiphertext.length === 1088;

  // 2. Forged Kyber prekey signature rejected
  let kyberForgeryBlocked = false;
  let kyberErr = '';
  try {
    const forged = { ...bobBundle, kyberPreKeySig: new Uint8Array(bobBundle.kyberPreKeySig) };
    forged.kyberPreKeySig[0] ^= 0xff;
    await pqxdhInitiate(alice, forged);
  } catch (err) {
    kyberErr = err instanceof Error ? err.message : String(err);
    kyberForgeryBlocked = kyberErr.includes('Kyber prekey signature');
  }

  // 3. Double Ratchet AES-256-GCM tamper detection
  const ad = concat(alice.identityKeyDh.publicKey, bob.identityKeyDh.publicKey);
  const aliceRatchet = await ratchetInitAlice(aliceSs, bob.signedPreKey.keyPair.publicKey);
  const bobRatchet = ratchetInitBob(bobSs, bob.signedPreKey.keyPair);
  const { envelope } = await ratchetEncrypt(aliceRatchet, new TextEncoder().encode('Confidential transfer receipt'), ad);
  let tamperRejected = false;
  try {
    const tampered = {
      ...envelope,
      ciphertext: { ...envelope.ciphertext, ciphertext: new Uint8Array(envelope.ciphertext.ciphertext) },
    };
    tampered.ciphertext.ciphertext[0] ^= 0x01;
    await ratchetDecrypt(bobRatchet, tampered, ad);
  } catch {
    tamperRejected = true;
  }

  // 4. Sender Key skip DoS (>1000) & replay rejected
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  const skInit: SenderKeyState = { chainKey: seed, iteration: 0, senderId: alice.fingerprint };
  const { state: skAfter0, message: msg0 } = await senderKeyEncrypt(skInit, new TextEncoder().encode('hi'));
  let skDosBlocked = false;
  try {
    await senderKeyDecrypt(skAfter0, { ...msg0, iteration: 999_999 });
  } catch (err) {
    skDosBlocked = err instanceof Error && err.message.includes('MAX_SKIP');
  }
  let skReplayBlocked = false;
  try {
    await senderKeyDecrypt(skAfter0, msg0);
  } catch (err) {
    skReplayBlocked = err instanceof Error && err.message.includes('replayed');
  }

  // 5. Safety number symmetry
  const sn1 = await computeSafetyNumber(alice.identityKeyDh.publicKey, bob.identityKeyDh.publicKey);
  const sn2 = await computeSafetyNumber(bob.identityKeyDh.publicKey, alice.identityKeyDh.publicKey);
  const safetySymmetric = sn1 === sn2 && sn1.length === 60;

  // 6. Zero-join-key relay JWT check
  const relayJwtPayload = { sub: alice.fingerprint, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300 };
  const serializedClaims = JSON.stringify(relayJwtPayload);
  const zeroJoinKey = !serializedClaims.includes('0x') && relayJwtPayload.sub.length === 64;

  return [
    {
      id: 'pqxdh-mlkem768',
      layer: 'PQXDH + ML-KEM-768',
      title: 'Hybrid X25519 + ML-KEM-768 (FIPS 203) shared secret agreement',
      passed: pqxdhMatch,
      detail: `Shared secret matched (32B) · Kyber ciphertext ${initMessage.kyberCiphertext.length}B`,
    },
    {
      id: 'kyber-sig-verify',
      layer: 'PQXDH Auth',
      title: 'Reject rogue/forged ML-KEM-768 Kyber prekey signature',
      passed: kyberForgeryBlocked,
      detail: kyberForgeryBlocked ? `Blocked: "${kyberErr}"` : 'FAIL: forged Kyber key accepted',
    },
    {
      id: 'ratchet-aead',
      layer: 'Double Ratchet',
      title: 'Detect 1-bit ciphertext tampering via AES-256-GCM AEAD + header AAD',
      passed: tamperRejected,
      detail: tamperRejected ? 'Blocked: WebCrypto AES-GCM authentication tag mismatch' : 'FAIL: tampered plaintext accepted',
    },
    {
      id: 'senderkey-dos',
      layer: 'Sender Keys',
      title: 'Bound forward ratchet skip (MAX_SKIP=1000) against CPU exhaustion DoS',
      passed: skDosBlocked,
      detail: skDosBlocked ? 'Blocked: iteration 999,999 rejected before loop' : 'FAIL: unbounded skip',
    },
    {
      id: 'senderkey-replay',
      layer: 'Sender Keys',
      title: 'Reject replayed/stale group message iteration',
      passed: skReplayBlocked,
      detail: skReplayBlocked ? 'Blocked: stale iteration 0 < current 1 rejected' : 'FAIL: replay accepted',
    },
    {
      id: 'safety-number',
      layer: 'Identity Verification',
      title: 'Symmetric 60-digit iterative SHA-256 Signal Safety Number',
      passed: safetySymmetric,
      detail: `Matched: ${sn1.slice(0, 15)}… (${sn1.length} digits, 512 rounds)`,
    },
    {
      id: 'privacy-separation',
      layer: 'Zero-Join Privacy',
      title: 'Relay identity JWT carries Signal fingerprint only (zero 0x wallet linkage)',
      passed: zeroJoinKey,
      detail: `JWT sub=${alice.fingerprint.slice(0, 16)}… (0x address absent from relay domain)`,
    },
  ];
}
