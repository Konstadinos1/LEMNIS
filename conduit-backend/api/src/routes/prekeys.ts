import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sha256Hex, verifyEd25519Raw } from '../crypto/ed25519.js';

const KEY_BYTES_32 = 32;
const SIG_BYTES_64 = 64;
const MLKEM768_PUBKEY_BYTES = 1184;

const Byte32Array = z.array(z.number().int().min(0).max(255)).length(KEY_BYTES_32);
const Byte64Array = z.array(z.number().int().min(0).max(255)).length(SIG_BYTES_64);
const KyberPubArray = z.array(z.number().int().min(0).max(255)).length(MLKEM768_PUBKEY_BYTES);

const ReplenishSchema = z.object({
  oneTimePreKeys: z.array(z.object({
    keyId: z.number().int().nonnegative(),
    publicKey: Byte32Array,
  })).min(1).max(100),
});

const RegisterSchema = z.object({
  identityKeyDh: Byte32Array,
  identityKeyEd: Byte32Array,
  registrationId: z.number().int().positive(),
  deviceId: z.number().int().positive().default(1),
  signedPreKey: z.object({
    keyId: z.number().int().nonnegative(),
    publicKey: Byte32Array,
    signature: Byte64Array,
  }),
  kyberPreKey: z.object({
    keyId: z.number().int().nonnegative(),
    publicKey: KyberPubArray,
    signature: Byte64Array,
  }),
  oneTimePreKeys: z.array(z.object({
    keyId: z.number().int().nonnegative(),
    publicKey: Byte32Array,
  })).max(100),
  pushToken: z.string().optional(),
  pushPlatform: z.enum(['apns', 'fcm']).optional(),
});

export type RegisterPrekeysPayload = z.infer<typeof RegisterSchema>;

export interface StoredPreKeyBundle {
  registrationId: number;
  identityKeyDh: number[];
  identityKeyEd: number[];
  signedPreKeyId: number;
  signedPreKey: number[];
  signedPreKeySignature: number[];
  kyberPreKeyId: number;
  kyberPreKey: number[];
  kyberPreKeySig: number[];
  kyberPreKeySignature: number[];
  oneTimePreKeyId?: number;
  oneTimePreKey?: number[];
  otkRemaining: number;
}

export interface PrekeysRouterOptions {
  /** Use an in-memory store instead of forwarding to the Elixir relay (tests / local demo). */
  useMemoryStore?: boolean;
}

interface MemoryIdentityRecord {
  payload: RegisterPrekeysPayload;
  otks: Array<{ keyId: number; publicKey: number[] }>;
}

export async function prekeysRouter(app: FastifyInstance, opts: PrekeysRouterOptions = {}) {
  const memoryStore = new Map<string, MemoryIdentityRecord>();
  const useMemory = opts.useMemoryStore ?? process.env.CONDUIT_LOCAL_DEMO === 'true';

  /**
   * POST /api/prekeys/register
   * Enforces:
   * 1. Caller JWT `sub` === SHA-256(identityKeyDh) (prevents overwriting another user's bundle).
   * 2. Caller JWT `edKey` === hex(identityKeyEd).
   * 3. Valid Ed25519 signatures on BOTH signedPreKey and kyberPreKey (prevents PQXDH downgrade).
   */
  app.post('/register', { preHandler: [app.authenticate] }, async (req, reply) => {
    const body = RegisterSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: body.error.flatten() });
    }

    const d = body.data;
    const user = req.user as { sub?: string; edKey?: string } | undefined;
    const dhBuf = Buffer.from(d.identityKeyDh);
    const edBuf = Buffer.from(d.identityKeyEd);
    const derivedFp = sha256Hex(dhBuf);

    if (!user?.sub || user.sub.toLowerCase() !== derivedFp) {
      return reply.status(403).send({ error: 'fingerprint_ownership_mismatch' });
    }
    if (user.edKey && user.edKey.toLowerCase() !== edBuf.toString('hex')) {
      return reply.status(403).send({ error: 'identity_key_mismatch' });
    }

    const spkValid = verifyEd25519Raw(edBuf, Buffer.from(d.signedPreKey.signature), Buffer.from(d.signedPreKey.publicKey));
    if (!spkValid) {
      return reply.status(400).send({ error: 'invalid_signed_prekey_signature' });
    }
    const kyberValid = verifyEd25519Raw(edBuf, Buffer.from(d.kyberPreKey.signature), Buffer.from(d.kyberPreKey.publicKey));
    if (!kyberValid) {
      return reply.status(400).send({ error: 'invalid_kyber_prekey_signature' });
    }

    if (useMemory) {
      memoryStore.set(derivedFp, { payload: d, otks: [...d.oneTimePreKeys] });
      return reply.status(201).send({ ok: true, fingerprint: derivedFp });
    }

    const relayUrl = `${process.env.RELAY_INTERNAL_URL ?? 'http://relay:4000'}/internal/prekeys/register`;
    const res = await fetch(relayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(d),
    });

    if (!res.ok) {
      req.log.warn({ status: res.status }, 'relay prekey registration failed');
      return reply.status(502).send({ error: 'relay_error' });
    }

    return reply.status(201).send({ ok: true, fingerprint: derivedFp });
  });

  app.post('/replenish', { preHandler: [app.authenticate] }, async (req, reply) => {
    const body = ReplenishSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: body.error.flatten() });
    }

    const fingerprint = (req.user as { sub?: string } | undefined)?.sub?.toLowerCase();
    if (!fingerprint || !/^[0-9a-f]{64}$/.test(fingerprint)) {
      return reply.status(401).send({ error: 'unauthenticated' });
    }

    if (useMemory) {
      const rec = memoryStore.get(fingerprint);
      if (!rec) return reply.status(404).send({ error: 'identity_not_found' });
      const existingIds = new Set(rec.otks.map((k) => k.keyId));
      let added = 0;
      for (const otk of body.data.oneTimePreKeys) {
        if (!existingIds.has(otk.keyId)) {
          rec.otks.push(otk);
          existingIds.add(otk.keyId);
          added += 1;
        }
      }
      return reply.send({ ok: true, added });
    }

    const relayUrl = `${process.env.RELAY_INTERNAL_URL ?? 'http://relay:4000'}/internal/prekeys/replenish`;
    const res = await fetch(relayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fingerprint, oneTimePreKeys: body.data.oneTimePreKeys }),
    });

    if (res.status === 404) return reply.status(404).send({ error: 'identity_not_found' });
    if (!res.ok) {
      req.log.warn({ status: res.status }, 'relay OTK replenishment failed');
      return reply.status(502).send({ error: 'relay_error' });
    }

    return reply.send(await res.json());
  });

  app.get('/:fingerprint', { preHandler: [app.authenticate] }, async (req, reply) => {
    const fingerprint = ((req.params as { fingerprint: string }).fingerprint ?? '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(fingerprint)) {
      return reply.status(400).send({ error: 'invalid_fingerprint' });
    }

    if (useMemory) {
      const rec = memoryStore.get(fingerprint);
      if (!rec) return reply.status(404).send({ error: 'not_found' });
      const consumedOtk = rec.otks.shift();
      const d = rec.payload;
      const bundle: StoredPreKeyBundle = {
        registrationId: d.registrationId,
        identityKeyDh: d.identityKeyDh,
        identityKeyEd: d.identityKeyEd,
        signedPreKeyId: d.signedPreKey.keyId,
        signedPreKey: d.signedPreKey.publicKey,
        signedPreKeySignature: d.signedPreKey.signature,
        kyberPreKeyId: d.kyberPreKey.keyId,
        kyberPreKey: d.kyberPreKey.publicKey,
        kyberPreKeySig: d.kyberPreKey.signature,
        kyberPreKeySignature: d.kyberPreKey.signature,
        oneTimePreKeyId: consumedOtk?.keyId,
        oneTimePreKey: consumedOtk?.publicKey,
        otkRemaining: rec.otks.length,
      };
      return reply.send(bundle);
    }

    const relayUrl = `${process.env.RELAY_INTERNAL_URL ?? 'http://relay:4000'}/internal/prekeys/${fingerprint}`;
    const res = await fetch(relayUrl);

    if (res.status === 404) return reply.status(404).send({ error: 'not_found' });
    if (!res.ok) return reply.status(502).send({ error: 'relay_error' });

    return reply.send(await res.json());
  });
}
