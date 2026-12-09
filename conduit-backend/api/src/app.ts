import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import authPlugin from './middleware/auth.js';
import { swapRouter } from './routes/swap.js';
import { walletRouter } from './routes/wallet.js';
import { prekeysRouter } from './routes/prekeys.js';
import { allowlistRouter } from './routes/allowlist.js';
import { authRouter } from './routes/auth.js';
import { pushRouter } from './routes/push.js';
import type { PaymasterAdapter } from '../../paymaster/src/index.js';

export interface BuildAppOptions {
  jwtSecret?: string;
  logger?: boolean;
  localDemo?: boolean;
  paymaster?: PaymasterAdapter;
  rateLimitMax?: number;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error('JWT_SECRET (min 16 chars) is required');
  }

  const app = Fastify({
    logger: options.logger === false
      ? false
      : {
          level: process.env.LOG_LEVEL ?? 'info',
          redact: ['req.body', 'req.headers.authorization'],
        },
  });

  await app.register(helmet);

  await app.register(cors, {
    origin: process.env.CORS_ORIGIN ?? (options.localDemo ? true : false),
    methods: ['GET', 'POST'],
  });

  await app.register(jwt, {
    secret: jwtSecret,
    sign: { expiresIn: '1h' },
  });

  await app.register(rateLimit, {
    global: true,
    max: options.rateLimitMax ?? 120,
    timeWindow: '1 minute',
  });

  await app.register(authPlugin);

  app.get('/health', async () => ({
    ok: true,
    mode: options.localDemo ? 'local-demo' : 'production',
    ts: Date.now(),
  }));

  await app.register(authRouter, { prefix: '/auth' });
  await app.register(swapRouter, {
    prefix: '/api/swap',
    paymaster: options.paymaster,
    localDemo: options.localDemo,
  });
  await app.register(walletRouter, {
    prefix: '/api/wallet',
    paymaster: options.paymaster,
    localDemo: options.localDemo,
  });
  await app.register(prekeysRouter, {
    prefix: '/api/prekeys',
    useMemoryStore: options.localDemo,
  });
  await app.register(allowlistRouter, { prefix: '/api/tokens' });
  await app.register(pushRouter, {
    prefix: '/api/push',
    useMemoryStore: options.localDemo,
  });

  return app;
}
