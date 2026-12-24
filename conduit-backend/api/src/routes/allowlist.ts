import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

export const BASE_CHAIN_ID = 8453;

export interface AllowlistToken {
  readonly address: `0x${string}`;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly chainId: number;
  readonly isAllowlisted: true;
}

export const BASE_ALLOWLIST_TOKENS: readonly AllowlistToken[] = [
  {
    address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    chainId: BASE_CHAIN_ID,
    isAllowlisted: true,
  },
  {
    address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
    symbol: 'EURC',
    name: 'Euro Coin',
    decimals: 6,
    chainId: BASE_CHAIN_ID,
    isAllowlisted: true,
  },
  {
    address: '0x4200000000000000000000000000000000000006',
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
    chainId: BASE_CHAIN_ID,
    isAllowlisted: true,
  },
  {
    address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
    symbol: 'cbBTC',
    name: 'Coinbase Wrapped BTC',
    decimals: 8,
    chainId: BASE_CHAIN_ID,
    isAllowlisted: true,
  },
] as const;

export function isAllowlistedBaseToken(address: string): boolean {
  const lower = address.toLowerCase();
  return BASE_ALLOWLIST_TOKENS.some((t) => t.address.toLowerCase() === lower);
}

const AllowlistQuerySchema = z.object({
  chainId: z.coerce.number().int().positive().default(BASE_CHAIN_ID),
});

export async function allowlistRouter(app: FastifyInstance) {
  /**
   * GET /api/tokens/allowlist
   * Returns the curated token allowlist for Base (chainId 8453).
   */
  app.get('/allowlist', async (req, reply) => {
    const parsed = AllowlistQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_chain_id' });
    }
    if (parsed.data.chainId !== BASE_CHAIN_ID) {
      return reply.status(400).send({ error: 'unsupported_chain', supportedChains: [BASE_CHAIN_ID] });
    }

    return reply.send({
      chainId: BASE_CHAIN_ID,
      tokens: BASE_ALLOWLIST_TOKENS,
      updatedAt: Date.now(),
    });
  });
}
