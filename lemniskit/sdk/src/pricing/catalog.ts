/**
 * Prices used by the estimator.
 *
 * AWS prices are generated from Amazon's official price list; refresh them with
 * `npm run prices:refresh -w @lemnis/sdk`. Akash publishes no such list, so its
 * prices are checked by hand and each one names its source.
 */
import { AWS_PRICES } from './aws-prices.generated.js';

export { AWS_PRICES, AWS_PRICES_PUBLISHED } from './aws-prices.generated.js';

export const AKASH_PRICES_CHECKED_AT = '2026-12-24';
export const HOURS_PER_MONTH = 730;
export const MICRO_USD_PER_USD = 1_000_000;
export const DEFAULT_MARKUP_PERCENT = 20;
export const MAX_MARKUP_PERCENT = 25;
export const TARGET_SAVINGS_RATIO = 0.5;

export const AWS_EGRESS_FREE_GIB_MONTH = 100;
export const AWS_FARGATE_FREE_DISK_GIB = 20;

/**
 * Default prices in Akash's provider software, USD per month. Traffic has no price there.
 * Source: charts/akash-provider/scripts/price_script_generic.sh in akash-network/helm-charts.
 */
export const AKASH_DEFAULT_RATES = {
  vcpuMonthUsd: 1.6,
  memoryGiBMonthUsd: 0.8,
  storageGiBMonthUsd: 0.02,
} as const;

/** Providers set their own prices, often above the defaults, so estimates assume double. */
export const AKASH_SAFETY_FACTOR = 2;

export const GPU_MODELS = ['h100', 'a100'] as const;
export type GpuModel = (typeof GPU_MODELS)[number];

export interface GpuPrice {
  readonly displayName: string;
  /** The smallest machine AWS rents this GPU in, and how many it holds. */
  readonly awsInstance: string;
  readonly awsGpusPerMachine: number;
  readonly awsHourlyUsd: number;
  readonly awsThreeYearHourlyUsd: number;
  /** Average and range of recent Akash offers, per GPU. */
  readonly akashHourlyUsd: { readonly low: number; readonly typical: number; readonly high: number };
  readonly akashSources: readonly string[];
  /** Asked for explicitly where one model name covers cards with different memory. */
  readonly sdlMemory?: string;
}

function awsGpuPrice(model: GpuModel) {
  const machine = AWS_PRICES.gpus[model];
  return {
    awsInstance: machine.instance,
    awsGpusPerMachine: machine.gpus,
    awsHourlyUsd: machine.machineHourly / machine.gpus,
    awsThreeYearHourlyUsd: machine.threeYearMachineHourly / machine.gpus,
  };
}

export const GPU_CATALOG: Readonly<Record<GpuModel, GpuPrice>> = {
  h100: {
    ...awsGpuPrice('h100'),
    displayName: 'H100',
    akashHourlyUsd: { low: 2.55, typical: 2.73, high: 3.16 },
    akashSources: [
      'https://akash.network/pricing/gpus/h100/ (average, 2026-12-22)',
      'https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/ (offers, 2026-12-08)',
    ],
  },
  a100: {
    ...awsGpuPrice('a100'),
    displayName: 'A100 80GB',
    akashHourlyUsd: { low: 1.07, typical: 1.49, high: 1.49 },
    akashSources: [
      'https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/ (average, 2026-12-08)',
      'https://computeprices.com/providers/akash (low, 2026-12-01)',
    ],
    sdlMemory: '80Gi',
  },
};

/** ICP storage fee on a 13-node subnet. Source: rs/config/src/subnet_config.rs in dfinity/ic, 2026-12-23. */
const ICP_STORAGE_CYCLES_PER_GIB_SECOND = 317_500;
const SECONDS_PER_MONTH = HOURS_PER_MONTH * 3_600;
/** 1 trillion cycles cost 1 XDR. */
export const USD_PER_TRILLION_CYCLES = 1.37;

export const ICP_STORAGE_GIB_MONTH_USD =
  ((ICP_STORAGE_CYCLES_PER_GIB_SECOND * SECONDS_PER_MONTH) / 1e12) * USD_PER_TRILLION_CYCLES;

export function usdToMicroUsd(usd: number): bigint {
  return BigInt(Math.max(0, Math.round(usd * MICRO_USD_PER_USD)));
}

export function microUsdToUsd(microUsd: bigint | number): number {
  return Number(microUsd) / MICRO_USD_PER_USD;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
