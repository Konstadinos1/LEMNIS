import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createPublicClient, http, erc20Abi, encodeFunctionData, parseAbi, type Address } from 'viem';
import { base } from 'viem/chains';
import type { UserOperation } from 'viem/account-abstraction';
import {
  defaultPaymasterAdapter,
  type PaymasterAdapter,
} from '../../../paymaster/src/index.js';
import { BASE_ALLOWLIST_TOKENS, BASE_CHAIN_ID, isAllowlistedBaseToken } from './allowlist.js';

const EthAddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

const BalanceQuerySchema = z.object({
  address: EthAddressSchema,
  chainId: z.coerce.number().int().positive(),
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

const SendBodySchema = z.object({
  userOp:         UserOpSchema,
  tokenAddress:   EthAddressSchema,
  to:             EthAddressSchema,
  amount:         z.string().regex(/^[1-9]\d*$/),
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

// Standard ERC-4337 Smart Account execute(dest, value, func) ABI wrapper.
const SMART_ACCOUNT_EXECUTE_ABI = parseAbi([
  'function execute(address dest, uint256 value, bytes func) external',
]);

export function encodeSmartAccountErc20Transfer(
  tokenAddress: Address,
  to: Address,
  amount: bigint,
): `0x${string}` {
  const erc20TransferData = encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [to, amount],
  });
  return encodeFunctionData({
    abi: SMART_ACCOUNT_EXECUTE_ABI,
    functionName: 'execute',
    args: [tokenAddress, 0n, erc20TransferData],
  });
}

export interface WalletRouterOptions {
  paymaster?: PaymasterAdapter;
  localDemo?: boolean;
}

const publicClient = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL) });

export async function walletRouter(app: FastifyInstance, opts: WalletRouterOptions = {}) {
  const paymaster = opts.paymaster ?? defaultPaymasterAdapter;
  const localDemo = opts.localDemo ?? process.env.CONDUIT_LOCAL_DEMO === 'true';

  app.get('/balances', { preHandler: [app.authenticate] }, async (req, reply) => {
    const params = BalanceQuerySchema.safeParse(req.query);
    if (!params.success) {
      return reply.status(400).send({ error: 'invalid_params' });
    }
    if (params.data.chainId !== BASE_CHAIN_ID) {
      return reply.status(400).send({ error: 'unsupported_chain' });
    }

    if (localDemo) {
      return reply.send([
        { token: BASE_ALLOWLIST_TOKENS[0], balance: '2450000000', balanceUsd: 2450.0 },
        { token: BASE_ALLOWLIST_TOKENS[2], balance: '650000000000000000', balanceUsd: 2223.0 },
      ]);
    }

    const address = params.data.address as Address;

    try {
      const results = await publicClient.multicall({
        contracts: BASE_ALLOWLIST_TOKENS.map((token) => ({
          address: token.address,
          abi:     erc20Abi,
          functionName: 'balanceOf' as const,
          args:    [address],
        })),
        allowFailure: true,
      });

      const balances = BASE_ALLOWLIST_TOKENS
        .map((token, i) => {
          const result = results[i];
          const balance = result?.status === 'success' ? String(result.result as bigint) : '0';
          return { token, balance, balanceUsd: 0 };
        })
        .filter((b) => b.balance !== '0');

      return reply.send(balances);
    } catch (err) {
      req.log.error({ err }, 'multicall balance fetch failed');
      return reply.status(502).send({ error: 'rpc_error' });
    }
  });

  app.post('/send', { preHandler: [app.authenticate] }, async (req, reply) => {
    const parsed = SendBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_body', detail: parsed.error.flatten() });
    }

    const { userOp, tokenAddress, to, amount, accountAddress } = parsed.data;

    if (userOp.sender.toLowerCase() !== accountAddress.toLowerCase()) {
      return reply.status(400).send({ error: 'sender_address_mismatch' });
    }

    if (!isAllowlistedBaseToken(tokenAddress)) {
      return reply.status(400).send({ error: 'token_not_allowlisted' });
    }

    let withinLimit = false;
    try {
      withinLimit = await paymaster.isWithinSponsorshipLimit(accountAddress);
    } catch (err) {
      req.log.error({ err }, 'sponsorship limit check failed — failing closed');
      return reply.status(503).send({ error: 'sponsorship_check_unavailable' });
    }
    if (!withinLimit) {
      return reply.status(429).send({ error: 'sponsorship_limit_exceeded' });
    }

    // Wrap ERC-20 transfer inside SmartAccount.execute(token, 0, transferCalldata)
    // because ERC-4337 EntryPoint calls userOp.callData on the smart account itself.
    const callData = encodeSmartAccountErc20Transfer(
      tokenAddress as Address,
      to as Address,
      BigInt(amount),
    );

    const opWithCallData = { ...userOp, callData } as unknown as UserOperation<'0.7'>;

    try {
      const result = await paymaster.sponsorUserOperation(opWithCallData);
      return reply.send({ userOpHash: result.userOpHash, sponsoredOp: result.sponsoredOp });
    } catch (err) {
      req.log.error({ err }, 'sponsorUserOperation failed for send');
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
      req.log.error({ err }, 'UserOperation submission failed (wallet/submit)');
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

  app.get('/tx/:txHash', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { txHash } = req.params as { txHash: string };
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return reply.status(400).send({ error: 'invalid_tx_hash' });
    }

    if (localDemo) {
      return reply.send({ status: 'confirmed', blockNumber: '24891204', gasUsed: '142850' });
    }

    try {
      const receipt = await publicClient.getTransactionReceipt({
        hash: txHash as `0x${string}`,
      });
      return reply.send({
        status:      receipt.status === 'success' ? 'confirmed' : 'reverted',
        blockNumber: receipt.blockNumber.toString(),
        gasUsed:     receipt.gasUsed.toString(),
      });
    } catch {
      return reply.status(404).send({ error: 'tx_not_found' });
    }
  });
}
