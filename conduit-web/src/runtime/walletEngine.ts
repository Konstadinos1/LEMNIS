/**
 * Conduit ERC-4337 Base Smart Wallet Engine
 * Models the Passkey Smart Account on Base (chainId 8453), curated token allowlist,
 * deterministic 0x Swap v2 quoting, Pimlico verifying paymaster 50M gas/24h budget,
 * Social Recovery Guardians, and Scoped Session Keys.
 */

export const BASE_CHAIN_ID = 8453;
export const DAILY_GAS_CAP = 50_000_000;
export const ESTIMATED_SWAP_GAS = 185_000;
export const ESTIMATED_TRANSFER_GAS = 112_000;

export interface BaseToken {
  readonly address: `0x${string}`;
  readonly symbol: 'USDC' | 'EURC' | 'WETH' | 'cbBTC';
  readonly name: string;
  readonly decimals: number;
  readonly usdPrice: number;
}

export const BASE_TOKENS: readonly BaseToken[] = [
  { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6, usdPrice: 1.0 },
  { address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', symbol: 'EURC', name: 'Euro Coin', decimals: 6, usdPrice: 1.08 },
  { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18, usdPrice: 3420.0 },
  { address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', decimals: 8, usdPrice: 96500.0 },
];

export interface Guardian {
  id: string;
  label: string;
  address: string;
  addedAt: number;
  active: boolean;
}

export interface SessionKey {
  id: string;
  label: string;
  publicKeyShort: string;
  dailyLimitUsd: number;
  spentTodayUsd: number;
  allowedScope: string;
  expiresAt: number;
  revoked: boolean;
}

export interface SwapReceipt {
  txHash: `0x${string}`;
  sellSymbol: BaseToken['symbol'];
  buySymbol: BaseToken['symbol'];
  sellAmount: string;
  buyAmount: string;
  usdValue: number;
  gasSponsored: number;
  timestamp: number;
}

export interface WalletState {
  smartAccountAddress: `0x${string}`;
  isDeployed: boolean;
  passkeyCredentialId: string;
  balances: Record<BaseToken['symbol'], number>;
  gasUsed24h: number;
  guardians: Guardian[];
  recoveryThreshold: number;
  sessionKeys: SessionKey[];
  receipts: SwapReceipt[];
}

export function createInitialWalletState(): WalletState {
  const now = Date.now();
  return {
    smartAccountAddress: '0x7A4c9E21b608F3E4a81C2F49d560B1e9a9E4C812',
    isDeployed: true,
    passkeyCredentialId: 'pk_secp256r1_enclave_9f41c8a2',
    balances: {
      USDC: 4250.0,
      EURC: 1120.0,
      WETH: 1.15,
      cbBTC: 0.042,
    },
    gasUsed24h: 740_000,
    guardians: [
      { id: 'g-1', label: 'Hardware YubiKey (Backup)', address: '0x4E19…82B1', addedAt: now - 86_400_000 * 18, active: true },
      { id: 'g-2', label: 'Trusted Co-Founder Vault', address: '0x91D3…44F0', addedAt: now - 86_400_000 * 12, active: true },
      { id: 'g-3', label: 'Cold Ledger Multisig', address: '0x2C88…19A7', addedAt: now - 86_400_000 * 5, active: true },
    ],
    recoveryThreshold: 2,
    sessionKeys: [
      {
        id: 'sk-1',
        label: 'In-Chat Micro-Swaps',
        publicKeyShort: '0x04a9f2…881c (P-256)',
        dailyLimitUsd: 250,
        spentTodayUsd: 45,
        allowedScope: '0x Permit2 Swap · Base Allowlist only',
        expiresAt: now + 86_400_000,
        revoked: false,
      },
    ],
    receipts: [
      {
        txHash: '0x9b4f21c8e7a1043d89f2e61c5a8b0312d44e7a901c2b3d4e5f6a7b8c9d0e1f2a',
        sellSymbol: 'USDC',
        buySymbol: 'WETH',
        sellAmount: '500.00',
        buyAmount: '0.145979',
        usdValue: 500,
        gasSponsored: 185_000,
        timestamp: now - 3_600_000 * 2,
      },
    ],
  };
}

export interface SwapQuoteResult {
  sellToken: BaseToken;
  buyToken: BaseToken;
  sellAmount: number;
  buyAmount: number;
  minBuyAmount: number;
  feeUsd: number;
  usdValue: number;
  rate: number;
  slippageBps: number;
  estimatedGas: number;
}

export function computeBaseSwapQuote(
  sellSymbol: BaseToken['symbol'],
  buySymbol: BaseToken['symbol'],
  sellAmount: number,
  slippageBps: number,
): SwapQuoteResult {
  if (sellSymbol === buySymbol) throw new Error('Sell and buy tokens must differ');
  if (!Number.isFinite(sellAmount) || sellAmount <= 0) throw new Error('Amount must be greater than zero');
  if (slippageBps < 1 || slippageBps > 500) throw new Error('Slippage must be 1–500 bps (0.01%–5%)');

  const sellToken = BASE_TOKENS.find((t) => t.symbol === sellSymbol)!;
  const buyToken = BASE_TOKENS.find((t) => t.symbol === buySymbol)!;
  const usdValue = sellAmount * sellToken.usdPrice;
  const feeUsd = usdValue * 0.0015; // 15 bps aggregator routing spread
  const buyAmount = Math.max(0, (usdValue - feeUsd) / buyToken.usdPrice);
  const minBuyAmount = buyAmount * (1 - slippageBps / 10_000);
  const rate = buyAmount / sellAmount;

  return {
    sellToken,
    buyToken,
    sellAmount,
    buyAmount,
    minBuyAmount,
    feeUsd,
    usdValue,
    rate,
    slippageBps,
    estimatedGas: ESTIMATED_SWAP_GAS,
  };
}

export function randomTxHash(): `0x${string}` {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
