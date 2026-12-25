import { AWS_PRICES } from '../pricing/aws-prices.generated.js';
import { ICP_STORAGE_GIB_MONTH_USD } from '../pricing/catalog.js';
import { LemnisManifestSchema } from '../schema/manifest.js';
import { estimateProjectSavings } from './estimator.js';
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
    id: 'fargate-worker',
    label: 'Worker on AWS Fargate',
    size: '2 vCPU, 4 GiB, 20 GiB disk',
    service: { cpu: 2, memory: '4Gi', storage: '20Gi', today: { aws: 'fargate' } },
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

export type ReferenceWorkloadId = (typeof REFERENCE_WORKLOADS)[number]['id'];

export interface ReferenceEstimate {
  readonly id: ReferenceWorkloadId;
  readonly label: string;
  readonly size: string;
  readonly awsBaselineLabel: string;
  readonly awsMonthlyUsd: number;
  readonly awsThreeYearMonthlyUsd: number;
  readonly lemnisMonthlyUsd: number;
  readonly savedPercent: number;
}

/** Published tables are built from this, so they cannot drift from what the estimator says. */
export function referenceEstimates(): ReferenceEstimate[] {
  return REFERENCE_WORKLOADS.map(({ id, label, size, service }) => {
    const manifest = LemnisManifestSchema.parse({ project: 'reference', services: { app: { image: 'app:1', ...service } } });
    const estimate = estimateProjectSavings(manifest);
    return {
      id,
      label,
      size,
      awsBaselineLabel: estimate.services[0].awsBaselineLabel,
      awsMonthlyUsd: estimate.totalAwsMonthlyUsd,
      awsThreeYearMonthlyUsd: estimate.totalAwsThreeYearMonthlyUsd,
      lemnisMonthlyUsd: estimate.totalLemnisMonthlyUsd,
      savedPercent: estimate.totalSavedPercent,
    };
  });
}

const COMPARED_FILES_GIB = 100;

/** Why LEMNIS does not sell file storage: S3 against keeping the same files in a canister. */
export const FILE_STORAGE_COMPARISON = {
  gib: COMPARED_FILES_GIB,
  s3MonthlyUsd: roundCents(COMPARED_FILES_GIB * AWS_PRICES.s3StandardGibMonth),
  icpMonthlyUsd: roundCents(COMPARED_FILES_GIB * ICP_STORAGE_GIB_MONTH_USD),
} as const;
