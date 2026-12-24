/**
 * /auth — Challenge-response session token issuance.
 *
 * Security invariants:
 * 1. Real Ed25519 signature verification over the server-issued nonce.
 * 2. Cryptographic binding: fingerprint === hex(SHA-256(identityKeyDh)).
 * 3. Immutable TOFU key pinning: once a fingerprint is bound to an Ed25519 key,
 *    no other Ed25519 key can ever mint a JWT for that fingerprint.
 * 4. Bounded challenge store with TTL pruning to prevent memory DoS.
 */

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { constantTimeEqualUtf8, sha256Hex, verifyEd25519Raw } from '../crypto/ed25519.js';

const CHALLENGE_TTL_MS = 60_000;
const MAX_PENDING_CHALLENGES = 10_000;

const Hex32Schema = z.string().length(64).regex(/^[0-9a-f]+$/i);
const Hex64Schema = z.string().length(128).regex(/^[0-9a-f]+$/i);

const ChallengeSchema = z.object({
  fingerprint: Hex32Schema,
});

const SessionSchema = z.object({
  fingerprint:   Hex32Schema,
  challenge:     z.string().min(10).max(128),
  signature:     Hex64Schema,
  identityKeyEd: Hex32Schema,
  identityKeyDh: Hex32Schema,
});

export interface AuthRouterOptions {
  /** Optional external store mapping fingerprint -> pinned Ed25519 hex public key. */
  boundIdentityKeys?: Map<string, string>;
}

function pruneExpiredChallenges(store: Map<string, { challenge: string; expiresAt: number }>): void {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
}

export async function authRouter(app: FastifyInstance, opts: AuthRouterOptions = {}) {
  const pendingChallenges = new Map<string, { challenge: string; expiresAt: number }>();
  const boundIdentityKeys = opts.boundIdentityKeys ?? new Map<string, string>();

  app.post('/challenge', async (req, reply) => {
    const body = ChallengeSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body' });
    }

    if (pendingChallenges.size >= MAX_PENDING_CHALLENGES) {
      pruneExpiredChallenges(pendingChallenges);
      if (pendingChallenges.size >= MAX_PENDING_CHALLENGES) {
        return reply.status(503).send({ error: 'auth_store_busy' });
      }
    }

    const fingerprint = body.data.fingerprint.toLowerCase();
    const challenge = `conduit-auth:${randomUUID()}`;
    pendingChallenges.set(fingerprint, {
      challenge,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    return reply.send({ challenge });
  });

  app.post('/session', async (req, reply) => {
    const body = SessionSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: body.error.flatten() });
    }

    const fingerprint = body.data.fingerprint.toLowerCase();
    const edHex = body.data.identityKeyEd.toLowerCase();
    const dhBytes = Buffer.from(body.data.identityKeyDh, 'hex');

    // Enforce fingerprint === SHA-256(identityKeyDh)
    if (sha256Hex(dhBytes) !== fingerprint) {
      return reply.status(401).send({ error: 'fingerprint_mismatch' });
    }

    // Enforce immutable binding between fingerprint and Ed25519 identity key
    const pinnedEd = boundIdentityKeys.get(fingerprint);
    if (pinnedEd && pinnedEd !== edHex) {
      return reply.status(403).send({ error: 'identity_key_mismatch' });
    }

    const pending = pendingChallenges.get(fingerprint);
    if (!pending || pending.expiresAt < Date.now()) {
      pendingChallenges.delete(fingerprint);
      return reply.status(401).send({ error: 'challenge_expired_or_not_found' });
    }
    // Single-use nonce: always consume before verifying
    pendingChallenges.delete(fingerprint);

    if (!constantTimeEqualUtf8(body.data.challenge, pending.challenge)) {
      return reply.status(401).send({ error: 'challenge_mismatch' });
    }

    const pubKeyBytes = Buffer.from(edHex, 'hex');
    const sigBytes = Buffer.from(body.data.signature, 'hex');
    const msgBytes = Buffer.from(pending.challenge, 'utf8');

    if (!verifyEd25519Raw(pubKeyBytes, sigBytes, msgBytes)) {
      return reply.status(401).send({ error: 'invalid_signature' });
    }

    if (!pinnedEd) {
      boundIdentityKeys.set(fingerprint, edHex);
    }

    const token = app.jwt.sign({
      sub: fingerprint,
      edKey: edHex,
      type: 'session',
    });

    return reply.send({ token, fingerprint });
  });
}
