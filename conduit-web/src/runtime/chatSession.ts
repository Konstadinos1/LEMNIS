/**
 * Live Alice <-> Bob PQXDH + Double Ratchet session coordinator for Conduit Web.
 * Every message actually runs AES-256-GCM + Signal Double Ratchet encryption on
 * the sender side and decrypts on the receiver side, retaining exact wire bytes
 * so users can inspect what the blind Elixir relay sees.
 */

import {
  computeSafetyNumber,
  concat,
  exportPublicPreKeyBundle,
  generateConduitIdentity,
  pqxdhInitiate,
  pqxdhRespond,
  ratchetDecrypt,
  ratchetEncrypt,
  ratchetInitAlice,
  ratchetInitBob,
  toBase64,
  toHex,
  type ConduitIdentity,
  type RatchetEnvelope,
  type RatchetSession,
} from '../crypto/pqxdhEngine';
import type { SwapReceipt } from './walletEngine';

export type ChatParticipant = 'alice' | 'bob';

export interface WireMetadata {
  ivB64: string;
  ciphertextB64: string;
  tagB64: string;
  dhPubB64: string;
  pn: number;
  n: number;
  aadBytes: number;
  plaintextBytes: number;
}

export type DecryptedChatPayload =
  | { kind: 'text'; text: string }
  | { kind: 'swap_receipt'; text: string; receipt: SwapReceipt };

export interface ChatMessage {
  id: string;
  sender: ChatParticipant;
  payload: DecryptedChatPayload;
  timestamp: number;
  wire: WireMetadata;
  verified: boolean;
}

export interface LivePqxdhState {
  alice: ConduitIdentity;
  bob: ConduitIdentity;
  aliceRatchet: RatchetSession;
  bobRatchet: RatchetSession;
  adSession: Uint8Array;
  safetyNumber: string;
  kyberCiphertextBytes: number;
  sharedSecretHexPrefix: string;
  messages: ChatMessage[];
}

const RAT_HEADER_FIXED_BYTES = 40; // 32B X25519 pubkey + 4B pn + 4B n
const INITIAL_GREETING_ALICE = 'Session established over PQXDH (X25519 + ML-KEM-768). Relay sees ciphertext only.';
const INITIAL_REPLY_BOB = 'Verified your 60-digit safety number. Ready for gasless Base swap receipts.';

function extractWireMetadata(envelope: RatchetEnvelope, adLength: number, plaintextBytes: number): WireMetadata {
  return {
    ivB64: toBase64(envelope.ciphertext.iv),
    ciphertextB64: toBase64(envelope.ciphertext.ciphertext),
    tagB64: toBase64(envelope.ciphertext.tag),
    dhPubB64: toBase64(envelope.header.dh),
    pn: envelope.header.pn,
    n: envelope.header.n,
    aadBytes: adLength + RAT_HEADER_FIXED_BYTES,
    plaintextBytes,
  };
}

function createMessageId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `msg_${toHex(bytes)}`;
}

export async function sendEncryptedChatMessage(
  state: LivePqxdhState,
  sender: ChatParticipant,
  payload: DecryptedChatPayload,
): Promise<LivePqxdhState> {
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const senderSession = sender === 'alice' ? state.aliceRatchet : state.bobRatchet;
  const receiverSession = sender === 'alice' ? state.bobRatchet : state.aliceRatchet;

  const { session: nextSender, envelope } = await ratchetEncrypt(senderSession, encoded, state.adSession);
  const { session: nextReceiver, plaintext } = await ratchetDecrypt(receiverSession, envelope, state.adSession);
  const decoded = JSON.parse(new TextDecoder().decode(plaintext)) as DecryptedChatPayload;

  const message: ChatMessage = {
    id: createMessageId(),
    sender,
    payload: decoded,
    timestamp: Date.now(),
    wire: extractWireMetadata(envelope, state.adSession.length, encoded.length),
    verified: true,
  };

  return {
    ...state,
    aliceRatchet: sender === 'alice' ? nextSender : nextReceiver,
    bobRatchet: sender === 'alice' ? nextReceiver : nextSender,
    messages: [...state.messages, message],
  };
}

export async function bootstrapLivePqxdhSession(initialReceipt?: SwapReceipt): Promise<LivePqxdhState> {
  const [alice, bob] = await Promise.all([
    generateConduitIdentity('Alice (This Device)'),
    generateConduitIdentity('Bob (Peer Vault)'),
  ]);

  const bobBundle = exportPublicPreKeyBundle(bob);
  const { sharedSecret: aliceSs, initMessage } = await pqxdhInitiate(alice, bobBundle);
  const bobSs = await pqxdhRespond(bob, initMessage);

  if (toHex(aliceSs) !== toHex(bobSs)) {
    throw new Error('PQXDH shared secret divergence detected during session bootstrap');
  }

  const [aliceRatchet, safetyNumber] = await Promise.all([
    ratchetInitAlice(aliceSs, bob.signedPreKey.keyPair.publicKey),
    computeSafetyNumber(alice.identityKeyDh.publicKey, bob.identityKeyDh.publicKey),
  ]);
  const bobRatchet = ratchetInitBob(bobSs, bob.signedPreKey.keyPair);
  const adSession = concat(alice.identityKeyDh.publicKey, bob.identityKeyDh.publicKey);

  let state: LivePqxdhState = {
    alice,
    bob,
    aliceRatchet,
    bobRatchet,
    adSession,
    safetyNumber,
    kyberCiphertextBytes: initMessage.kyberCiphertext.length,
    sharedSecretHexPrefix: toHex(aliceSs).slice(0, 16),
    messages: [],
  };

  state = await sendEncryptedChatMessage(state, 'alice', { kind: 'text', text: INITIAL_GREETING_ALICE });
  state = await sendEncryptedChatMessage(state, 'bob', { kind: 'text', text: INITIAL_REPLY_BOB });
  if (initialReceipt) {
    state = await sendEncryptedChatMessage(state, 'alice', {
      kind: 'swap_receipt',
      text: 'Shared verified Base swap receipt via E2EE Double Ratchet.',
      receipt: initialReceipt,
    });
  }
  return state;
}

export function splitSafetyNumberGroups(safetyNumber: string): string[] {
  const groups: string[] = [];
  for (let i = 0; i < safetyNumber.length; i += 5) {
    groups.push(safetyNumber.slice(i, i + 5));
  }
  return groups;
}
