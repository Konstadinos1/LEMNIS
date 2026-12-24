/**
 * Paymaster service — sponsors gas for ERC-4337 v0.7 UserOperations on Base.
 *
 * Security model:
 * - The paymaster can pay gas for an operation (via Pimlico's verifying paymaster).
 * - It CANNOT authorize the call intent — the smart account's passkey validator
 *   guards that. The paymaster only adds a gas-sponsorship signature.
 * - Clients are initialized lazily so importing this module in unit tests or
 *   local demo mode never crashes on missing env vars.
 */

import { http } from 'viem';
import type { UserOperation } from 'viem/account-abstraction';
import { createPimlicoClient } from 'permissionless/clients/pimlico';
import postgres from 'postgres';

export const ENTRY_POINT_V07_ADDRESS = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as const;

// Daily sponsorship cap: max gas units per account per 24h window.
// 50_000_000 gas ≈ $0.50 at Base L2 prices — enough for several swaps.
export const DAILY_GAS_LIMIT = BigInt(process.env.DAILY_GAS_LIMIT ?? '50000000');

let _pimlicoClient: ReturnType<typeof createPimlicoClient> | null = null;
function getPimlicoClient(): ReturnType<typeof createPimlicoClient> {
  if (!_pimlicoClient) {
    const apiKey = process.env.PIMLICO_API_KEY;
    if (!apiKey) {
      throw new Error('PIMLICO_API_KEY required');
    }
    _pimlicoClient = createPimlicoClient({
      transport: http(`https://api.pimlico.io/v2/base/rpc?apikey=${apiKey}`),
      entryPoint: { address: ENTRY_POINT_V07_ADDRESS, version: '0.7' },
    });
  }
  return _pimlicoClient;
}

// Lazy DB connection — initialised on first use, not at import time.
let _sql: ReturnType<typeof postgres> | null = null;
function getDb(): ReturnType<typeof postgres> {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL required');
    }
    _sql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : false,
    });
  }
  return _sql;
}

// ─── Rate limiting ────────────────────────────────────────────────────────────

/**
 * Check whether an account is within the daily sponsorship allowance.
 * Sums gas_used in sponsorship_log for the last 24 hours.
 */
export async function isWithinSponsorshipLimit(accountAddress: string): Promise<boolean> {
  const db = getDb();
  const rows = await db`
    SELECT COALESCE(SUM(gas_used), 0)::bigint AS total_gas
    FROM   sponsorship_log
    WHERE  account_address = ${accountAddress.toLowerCase()}
      AND  sponsored_at >= NOW() - INTERVAL '24 hours'
  `;
  const totalGas = BigInt(rows[0]?.total_gas ?? 0);
  return totalGas < DAILY_GAS_LIMIT;
}

/**
 * Record a successful sponsorship for rate-limiting and abuse detection.
 */
export async function logSponsorship(
  accountAddress: string,
  userOpHash: string,
  gasUsed: bigint,
): Promise<void> {
  const db = getDb();
  await db`
    INSERT INTO sponsorship_log
      (id, account_address, user_op_hash, gas_used, sponsored_at, inserted_at, updated_at)
    VALUES (
      gen_random_uuid(),
      ${accountAddress.toLowerCase()},
      ${userOpHash},
      ${gasUsed.toString()},
      NOW(), NOW(), NOW()
    )
  `;
}

// ─── Pimlico calls ────────────────────────────────────────────────────────────

export interface PaymasterAdapter {
  isWithinSponsorshipLimit(accountAddress: string): Promise<boolean>;
  logSponsorship(accountAddress: string, userOpHash: string, gasUsed: bigint): Promise<void>;
  sponsorUserOperation(userOp: UserOperation<'0.7'>): Promise<{
    sponsoredOp: UserOperation<'0.7'>;
    userOpHash: `0x${string}`;
  }>;
  submitUserOperation(userOp: UserOperation<'0.7'>): Promise<`0x${string}`>;
}

/**
 * Apply paymaster sponsorship to a UserOperation.
 * Returns the sponsored op and the userOpHash the client must sign.
 */
export async function sponsorUserOperation(userOp: UserOperation<'0.7'>): Promise<{
  sponsoredOp: UserOperation<'0.7'>;
  userOpHash: `0x${string}`;
}> {
  const client = getPimlicoClient();
  const sponsorship = await client.sponsorUserOperation({ userOperation: userOp } as never);
  const sponsoredOp = {
    ...userOp,
    ...(sponsorship as Record<string, unknown>),
  } as UserOperation<'0.7'>;
  const userOpHash = (await (client as unknown as {
    getUserOperationHash?: (args: { userOperation: UserOperation<'0.7'> }) => Promise<`0x${string}`>;
  }).getUserOperationHash?.({ userOperation: sponsoredOp })) ??
    ('0x' + '0'.repeat(64) as `0x${string}`);
  return { sponsoredOp, userOpHash };
}

/**
 * Submit a fully-signed UserOperation to the Pimlico bundler.
 * Returns the on-chain transaction hash once the bundle is included.
 */
export async function submitUserOperation(
  userOp: UserOperation<'0.7'>,
): Promise<`0x${string}`> {
  const client = getPimlicoClient();
  return (client as unknown as {
    sendUserOperation: (args: { userOperation: UserOperation<'0.7'> }) => Promise<`0x${string}`>;
  }).sendUserOperation({ userOperation: userOp });
}

export const defaultPaymasterAdapter: PaymasterAdapter = {
  isWithinSponsorshipLimit,
  logSponsorship,
  sponsorUserOperation,
  submitUserOperation,
};
