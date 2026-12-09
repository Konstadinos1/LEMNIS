import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { UserOperation } from 'viem/account-abstraction';
import {
  defaultPaymasterAdapter,
  type PaymasterAdapter,
} from '../../../paymaster/src/index.js';
import { BASE_ALLOWLIST_TOKENS, BASE_CHAIN_ID, isAllowlistedBaseToken } from './allowlist.js';

const EthAddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

const QuoteQuerySchema = z.object({
  chainId:     z.coerce.number().int().positive(),
  sellToken:   EthAddressSchema,
  buyToken:    EthAddressSchema,
  sellAmount:  z.string().regex(/^[1-9]\d*$/),
  slippageBps: z.coerce.number().int().min(1).max(500).default(50),
});

const UserOpSchema = z.object({
  sender:               EthAddressSchema,
  nonce:                z.string(),
  callData:             z.string().startsWith('0x'),
  callGasLimit:         z.string().optional(),
  verificationGasLimit: z.string().optional(),
  preVerificationGas:   z.string().optional(),
  maxFeePerGas:         z.string().optional(),
  maxPriorityFeePerGas: z.string().optional(),
  signature:            z.string().optional(),
  factory:              z.string().optional(),
  factoryData:          z.string().optional(),
  paymaster:            z.string().optional(),
  paymasterData:        z.string().optional(),
  paymasterVerificationGasLimit: z.string().optional(),
  paymasterPostOpGasLimit:       z.string().optional(),
});

const ExecuteBodySchema = z.object({
  userOp:         UserOpSchema,
  quote:          z.record(z.unknown()),
  permit2:        z.record(z.unknown()).optional(),
  accountAddress: EthAddressSchema,
});

const SubmitBodySchema = z.object({
  userOp: UserOpSchema.extend({
    signature:            z.string().startsWith('0x'),
    callGasLimit:         z.string(),
    verificationGasLimit: z.string(),
    preVerificationGas:   z.string(),
    maxFeePerGas:         z.string(),
    maxPriorityFeePerGas: z.string(),
  }),
});

const ZEROX_BASE_URL = 'https://api.0x.org/swap/permit2/quote';

// Reference USD prices used strictly in explicit CONDUIT_LOCAL_DEMO mode.
const DEMO_USD_PRICES: Record<string, number> = {
  USDC: 1.0,
  EURC: 1.08,
  WETH: 3420.0,
  cbBTC: 96500.0,
};

export interface SwapRouterOptions {
  paymaster?: PaymasterAdapter;
  localDemo?: boolean;
}

function buildDemoSwapQuote(params: z.infer<typeof QuoteQuerySchema>) {
  const sellMeta = BASE_ALLOWLIST_TOKENS.find((t) => t.address.toLowerCase() === params.sellToken.toLowerCase())!;
  const buyMeta = BASE_ALLOWLIST_TOKENS.find((t) => t.address.toLowerCase() === params.buyToken.toLowerCase())!;
  const sellHuman = Number(params.sellAmount) / 10 ** sellMeta.decimals;
  const sellUsd = sellHuman * (DEMO_USD_PRICES[sellMeta.symbol] ?? 1);
  const feeUsd = sellUsd * 0.0015;
  const buyHuman = Math.max(0, (sellUsd - feeUsd) / (DEMO_USD_PRICES[buyMeta.symbol] ?? 1));
  const buyAmount = BigInt(Math.floor(buyHuman * 10 ** buyMeta.decimals)).toString();
  const minBuyAmount = BigInt(Math.floor(buyHuman * (1 - params.slippageBps / 10_000) * 10 ** buyMeta.decimals)).toString();

  return {
    chainId: BASE_CHAIN_ID,
    sellToken: sellMeta.address,
    buyToken: buyMeta.address,
    sellAmount: params.sellAmount,
    buyAmount,
    minBuyAmount,
    slippageBps: params.slippageBps,
    estimatedGas: '185000',
    source: 'conduit-local-demo',
  };
}

export async function swapRouter(app: FastifyInstance, opts: SwapRouterOptions = {}) {
  const paymaster = opts.paymaster ?? defaultPaymasterAdapter;
  const localDemo = opts.localDemo ?? process.env.CONDUIT_LOCAL_DEMO === 'true';

  app.get('/quote', { preHandler: [app.authenticate] }, async (req, reply) => {
    const params = QuoteQuerySchema.safeParse(req.query);
    if (!params.success) {
      return reply.status(400).send({ error: 'invalid_params', detail: params.error.flatten() });
    }
    if (params.data.chainId !== BASE_CHAIN_ID) {
      return reply.status(400).send({ error: 'unsupported_chain' });
    }
    if (!isAllowlistedBaseToken(params.data.sellToken) || !isAllowlistedBaseToken(params.data.buyToken)) {
      return reply.status(400).send({ error: 'token_not_allowlisted' });
    }
    if (params.data.sellToken.toLowerCase() === params.data.buyToken.toLowerCase()) {
      return reply.status(400).send({ error: 'identical_tokens' });
    }

    if (localDemo) {
      return reply.send(buildDemoSwapQuote(params.data));
    }

    const url = new URL(ZEROX_BASE_URL);
    url.searchParams.set('chainId',     String(params.data.chainId));
    url.searchParams.set('sellToken',   params.data.sellToken);
    url.searchParams.set('buyToken',    params.data.buyToken);
    url.searchParams.set('sellAmount',  params.data.sellAmount);
    url.searchParams.set('slippageBps', String(params.data.slippageBps));

    const upstream = await fetch(url.toString(), {
      headers: { '0x-api-key': process.env.ZEROX_API_KEY ?? '', '0x-version': 'v2' },
    });

    if (!upstream.ok) {
      req.log.warn({ status: upstream.status }, '0x API error');
      return reply.status(502).send({ error: 'upstream_error', detail: await upstream.text() });
    }

    return reply.send(await upstream.json());
  });

  app.post('/execute', { preHandler: [app.authenticate] }, async (req, reply) => {
    const parsed = ExecuteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: parsed.error.flatten() });
    }

    const { userOp, accountAddress } = parsed.data;

    // Prevent sponsorship-limit bypass: rate-limit key MUST match the actual UserOp sender.
    if (userOp.sender.toLowerCase() !== accountAddress.toLowerCase()) {
      return reply.status(400).send({ error: 'sender_address_mismatch' });
    }

    // Fail CLOSED on DB errors so a DB outage can never open unlimited gas sponsorship.
    let withinLimit = false;
    try {
      withinLimit = await paymaster.isWithinSponsorshipLimit(accountAddress);
    } catch (err) {
      req.log.error({ err }, 'sponsorship limit check failed — failing closed');
      return reply.status(503).send({ error: 'sponsorship_check_unavailable' });
    }

    if (!withinLimit) {
      return reply.status(429).send({
        error: 'sponsorship_limit_exceeded',
        message: 'Daily gas sponsorship limit reached.',
      });
    }

    try {
      const result = await paymaster.sponsorUserOperation(userOp as unknown as UserOperation<'0.7'>);
      return reply.send({ userOpHash: result.userOpHash, sponsoredOp: result.sponsoredOp });
    } catch (err) {
      req.log.error({ err }, 'Pimlico sponsorUserOperation failed');
      return reply.status(502).send({
        error: 'sponsorship_failed',
        detail: err instanceof Error ? err.message : 'bundler error',
      });
    }
  });

  app.post('/submit', { preHandler: [app.authenticate] }, async (req, reply) => {
    const parsed = SubmitBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: parsed.error.flatten() });
    }

    const typedOp = parsed.data.userOp as unknown as UserOperation<'0.7'>;

    let txHash: `0x${string}`;
    try {
      txHash = await paymaster.submitUserOperation(typedOp);
    } catch (err) {
      req.log.error({ err }, 'UserOperation submission failed');
      return reply.status(502).send({
        error: 'submit_failed',
        detail: err instanceof Error ? err.message : 'bundler error',
      });
    }

    const gasUsed =
      BigInt(typedOp.callGasLimit ?? '0') +
      BigInt(typedOp.verificationGasLimit ?? '0') +
      BigInt(typedOp.preVerificationGas ?? '0');

    paymaster.logSponsorship(typedOp.sender, txHash, gasUsed).catch((err) => {
      req.log.error({ err }, 'sponsorship_log write failed');
    });

    return reply.send({ txHash });
  });
}
