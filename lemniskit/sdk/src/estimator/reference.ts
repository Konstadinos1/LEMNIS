import { AWS_PRICES } from '../pricing/aws-prices.generated.js';
import { ICP_STORAGE_GIB_MONTH_USD } from '../pricing/catalog.js';
import { CLOUD_IDS, type CloudId } from '../pricing/clouds.js';
import { LemnisManifestSchema } from '../schema/manifest.js';
import { type ProjectSavingsEstimate, estimateProjectSavings } from './estimator.js';
import { roundCents } from './prices.js';

/** The workloads in every published price table: website, whitepaper, README and docs. */
const REFERENCE_WORKLOADS = [
  {
    id: 'web-api',
    label: 'Web API',
    size: '2 vCPU, 8 GiB, 20 GiB disk',
    service: { cpu: 2, memory: '8Gi', storage: '20Gi' },
  },
  {
    id: 'web-api-traffic',
    label: 'Web API with 500 GiB of traffic',
    size: '2 vCPU, 8 GiB, 20 GiB disk',
    service: { cpu: 2, memory: '8Gi', storage: '20Gi', usage: { egress: '500Gi' } },
  },
  {
    id: 'memory',
    label: 'Service with a lot of memory',
    size: '2 vCPU, 16 GiB, 20 GiB disk',
    service: { cpu: 2, memory: '16Gi', storage: '20Gi' },
  },
  {
    id: 'h100',
    label: 'H100 inference',
    size: '1 GPU, 8 vCPU, 32 GiB, 100 GiB disk',
    service: { cpu: 8, memory: '32Gi', storage: '100Gi', gpu: { model: 'h100', count: 1 } },
  },
  {
    id: 'a100',
    label: 'A100 80GB inference',
    size: '1 GPU, 8 vCPU, 32 GiB, 100 GiB disk',
    service: { cpu: 8, memory: '32Gi', storage: '100Gi', gpu: { model: 'a100', count: 1 } },
  },
] as const;

/** Priced by processor and memory instead of by server, and only AWS's is covered. */
const FARGATE_WORKER = {
  label: 'Worker on AWS Fargate',
  size: '2 vCPU, 4 GiB, 20 GiB disk',
  service: { cpu: 2, memory: '4Gi', storage: '20Gi', today: { aws: 'fargate' } },
} as const;

export type ReferenceWorkloadId = (typeof REFERENCE_WORKLOADS)[number]['id'];

/** One cell of a published price table. */
export interface ReferenceBaseline {
  readonly baselineLabel: string;
  readonly monthlyUsd: number;
  readonly threeYearMonthlyUsd: number | null;
  readonly savedPercent: number;
}

export interface ReferenceEstimate {
  readonly id: ReferenceWorkloadId;
  readonly label: string;
  readonly size: string;
  readonly clouds: Readonly<Record<CloudId, ReferenceBaseline>>;
  readonly lemnisMonthlyUsd: number;
}

/** Published tables are built from this, so they cannot drift from what the estimator says. */
export function referenceEstimates(): ReferenceEstimate[] {
  return REFERENCE_WORKLOADS.map(({ id, label, size, service }) => {
    const estimates = CLOUD_IDS.map((cloud) => [cloud, estimateOf({ ...service, today: cloud })] as const);
    return {
      id,
      label,
      size,
      clouds: Object.fromEntries(estimates.map(([cloud, estimate]) => [cloud, baselineOf(estimate)])) as Record<
        CloudId,
        ReferenceBaseline
      >,
      lemnisMonthlyUsd: estimates[0][1].totalLemnisMonthlyUsd,
    };
  });
}

/** "52% to 62%": the smallest and the largest saving across the clouds. */
export function savedRange({ clouds }: ReferenceEstimate): string {
  const percents = CLOUD_IDS.map((cloud) => clouds[cloud].savedPercent);
  const [least, most] = [Math.min(...percents), Math.max(...percents)];
  return least === most ? `${most}%` : `${least}% to ${most}%`;
}

export function fargateEstimate(): ReferenceBaseline & { label: string; size: string; lemnisMonthlyUsd: number } {
  const { label, size, service } = FARGATE_WORKER;
  const estimate = estimateOf(service);
  return { label, size, ...baselineOf(estimate), lemnisMonthlyUsd: estimate.totalLemnisMonthlyUsd };
}

function estimateOf(service: object): ProjectSavingsEstimate {
  const services = { app: { image: 'app:1', ...service } };
  return estimateProjectSavings(LemnisManifestSchema.parse({ project: 'reference', services }));
}

function baselineOf(estimate: ProjectSavingsEstimate): ReferenceBaseline {
  return {
    baselineLabel: estimate.services[0].baselineLabel,
    monthlyUsd: estimate.totalCloudMonthlyUsd,
    threeYearMonthlyUsd: estimate.totalCloudThreeYearMonthlyUsd,
    savedPercent: estimate.totalSavedPercent,
  };
}

const COMPARED_FILES_GIB = 100;

/** Why LEMNIS does not sell file storage: S3 against keeping the same files in a canister. */
export const FILE_STORAGE_COMPARISON = {
  gib: COMPARED_FILES_GIB,
  s3MonthlyUsd: roundCents(COMPARED_FILES_GIB * AWS_PRICES.s3StandardGibMonth),
  icpMonthlyUsd: roundCents(COMPARED_FILES_GIB * ICP_STORAGE_GIB_MONTH_USD),
} as const;
