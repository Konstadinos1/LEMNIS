import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db.js';

const RegisterBody = z.object({
  push_token: z.string().min(10).max(4096),
  platform: z.enum(['ios', 'android']),
  preview_key: z.string().min(40).max(64),
});

const UnregisterBody = z.object({
  push_token: z.string().min(10).max(4096),
});

export interface PushRouterOptions {
  useMemoryStore?: boolean;
}

export async function pushRouter(app: FastifyInstance, opts: PushRouterOptions = {}) {
  const memoryTokens = new Map<string, { push_token: string; platform: string; preview_key: string }>();
  const useMemory = opts.useMemoryStore ?? process.env.CONDUIT_LOCAL_DEMO === 'true';

  app.post('/register', { onRequest: [app.authenticate] }, async (req, reply) => {
    const body = RegisterBody.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body', details: body.error.flatten() });
    }

    const fingerprint = (req.user as { sub: string }).sub;
    const { push_token, platform, preview_key } = body.data;

    if (useMemory) {
      memoryTokens.set(fingerprint, { push_token, platform, preview_key });
      return reply.send({ ok: true });
    }

    const sql = getDb();
    const result = await sql`
      UPDATE identities
      SET    push_token    = ${push_token},
             push_platform = ${platform},
             preview_key   = decode(${preview_key}, 'base64'),
             updated_at    = now()
      WHERE  fingerprint   = ${fingerprint}
      RETURNING id
    `;

    if (result.count === 0) {
      await sql`
        INSERT INTO identities
          (id, fingerprint, registration_id, device_id,
           push_token, push_platform, preview_key,
           inserted_at, updated_at)
        VALUES (
          gen_random_uuid(),
          ${fingerprint},
          0,
          1,
          ${push_token},
          ${platform},
          decode(${preview_key}, 'base64'),
          now(),
          now()
        )
        ON CONFLICT (fingerprint) DO UPDATE
          SET push_token    = EXCLUDED.push_token,
              push_platform = EXCLUDED.push_platform,
              preview_key   = EXCLUDED.preview_key,
              updated_at    = now()
      `;
    }

    return reply.send({ ok: true });
  });

  app.post('/unregister', { onRequest: [app.authenticate] }, async (req, reply) => {
    const body = UnregisterBody.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'invalid_body' });
    }

    const fingerprint = (req.user as { sub: string }).sub;

    if (useMemory) {
      const existing = memoryTokens.get(fingerprint);
      if (existing && existing.push_token === body.data.push_token) {
        memoryTokens.delete(fingerprint);
      }
      return reply.send({ ok: true });
    }

    const sql = getDb();
    await sql`
      UPDATE identities
      SET    push_token  = NULL,
             push_platform = NULL,
             updated_at  = now()
      WHERE  fingerprint = ${fingerprint}
        AND  push_token  = ${body.data.push_token}
    `;

    return reply.send({ ok: true });
  });
}
