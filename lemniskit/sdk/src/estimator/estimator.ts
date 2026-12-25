import {
  AKASH_PRICES_CHECKED_AT,
  DEFAULT_MARKUP_PERCENT,
  GPU_CATALOG,
  HOURS_PER_MONTH,
  MAX_MARKUP_PERCENT,
  MICRO_USD_PER_USD,
  TARGET_SAVINGS_RATIO,
} from '../pricing/catalog.js';
import { CLOUDS } from '../pricing/clouds.js';
import type { LemnisManifest, ServiceManifest } from '../schema/manifest.js';
import { buildNotes } from './notes.js';
import {
  MIB_PER_GIB,
  akashMonthlyUsd,
  awsBaseline,
  lemnisServiceMonthlyUsd,
  roundCents,
  savedPercent,
  sizeOf,
  toGiB,
  trafficUsd,
} from './prices.js';

const CENTS_PER_USD = 100;

export interface ServiceEstimateLine {
  service: string;
  specSummary: string;
  awsBaselineLabel: string;
  awsMonthlyUsd: number;
  /** The same baseline on AWS's cheapest 3-year commitment with nothing upfront. */
  awsThreeYearMonthlyUsd: number;
  akashBaseMonthlyUsd: number;
  lemnisMonthlyUsd: number;
  /** The most the customer will pay; a provider bid above it is refused. */
  bidCapMonthlyUsd: number;
  bidCapHourlyUsd: number;
  savedMonthlyUsd: number;
  savedPercent: number;
  belowTargetSavings: boolean;
}

export interface ProjectSavingsEstimate {
  project: string;
  region?: string;
  awsPricesPublished: string;
  akashPricesCheckedAt: string;
  markupPercent: number;
  services: ServiceEstimateLine[];
  internetEgressGiB: number;
  awsEgressMonthlyUsd: number;
  fromAwsGiB: number;
  fromAwsStillPaidToAwsUsd: number;
  totalAwsMonthlyUsd: number;
  totalAwsThreeYearMonthlyUsd: number;
  totalLemnisMonthlyUsd: number;
  totalSavedMonthlyUsd: number;
  totalSavedPercent: number;
  notes: string[];
}

/**
 * Compare what a project costs on AWS with an estimate of what it would cost on
 * LEMNIS: Akash's price, plus the markup, plus traffic still paid to AWS.
 */
export function estimateProjectSavings(
  manifest: LemnisManifest,
  markupPercent: number = DEFAULT_MARKUP_PERCENT,
): ProjectSavingsEstimate {
  if (!(markupPercent >= 0 && markupPercent <= MAX_MARKUP_PERCENT)) {
    throw new Error(`Markup must be between 0% and ${MAX_MARKUP_PERCENT}% (protocol ceiling).`);
  }
  const services = Object.entries(manifest.services).map(([name, svc]) => estimateService(name, svc, markupPercent));
  const internetEgressGiB = sumUsage(manifest, 'egress');
  const fromAwsGiB = sumUsage(manifest, 'from_aws');
  const awsEgressMonthlyUsd = roundCents(trafficUsd(CLOUDS.aws.internetTiers, internetEgressGiB));
  const fromAwsStillPaidToAwsUsd = roundCents(trafficUsd(CLOUDS.aws.readBackTiers, fromAwsGiB));

  const total = (pick: (line: ServiceEstimateLine) => number, extra: number): number =>
    roundCents(services.reduce((sum, line) => sum + pick(line), extra));
  const totalAwsMonthlyUsd = total((line) => line.awsMonthlyUsd, awsEgressMonthlyUsd);
  const totalLemnisMonthlyUsd = total((line) => line.lemnisMonthlyUsd, fromAwsStillPaidToAwsUsd);

  const estimate: ProjectSavingsEstimate = {
    project: manifest.project,
    region: manifest.region,
    awsPricesPublished: CLOUDS.aws.pricesPublished,
    akashPricesCheckedAt: AKASH_PRICES_CHECKED_AT,
    markupPercent,
    services,
    internetEgressGiB: Math.round(internetEgressGiB),
    awsEgressMonthlyUsd,
    fromAwsGiB: Math.round(fromAwsGiB),
    fromAwsStillPaidToAwsUsd,
    totalAwsMonthlyUsd,
    totalAwsThreeYearMonthlyUsd: total((line) => line.awsThreeYearMonthlyUsd, awsEgressMonthlyUsd),
    totalLemnisMonthlyUsd,
    totalSavedMonthlyUsd: roundCents(totalAwsMonthlyUsd - totalLemnisMonthlyUsd),
    totalSavedPercent: savedPercent(totalAwsMonthlyUsd, totalLemnisMonthlyUsd),
    notes: [],
  };
  return { ...estimate, notes: buildNotes(manifest, estimate) };
}

function estimateService(name: string, svc: ServiceManifest, markupPercent: number): ServiceEstimateLine {
  const size = sizeOf(svc);
  const aws = awsBaseline(name, svc, size);
  const awsMonthlyUsd = roundCents(aws.hourlyUsd * HOURS_PER_MONTH + aws.diskMonthlyUsd);
  const lemnisMonthlyUsd = lemnisServiceMonthlyUsd(svc, markupPercent);
  // Rounded down, so the limit is never above half the AWS price.
  const bidCapMonthlyUsd = svc.max_monthly_price ?? floorTo(awsMonthlyUsd * TARGET_SAVINGS_RATIO, CENTS_PER_USD);
  const saved = savedPercent(awsMonthlyUsd, lemnisMonthlyUsd);
  const gpuTag = svc.gpu ? ` · ${svc.gpu.count}x ${GPU_CATALOG[svc.gpu.model].displayName}` : '';

  return {
    service: name,
    specSummary: `${size.vcpu} vCPU · ${formatGiB(size.memoryGiB)} · ${formatGiB(size.storageGiB)}${gpuTag}`,
    awsBaselineLabel: aws.label,
    awsMonthlyUsd,
    awsThreeYearMonthlyUsd: roundCents(aws.threeYearHourlyUsd * HOURS_PER_MONTH + aws.diskMonthlyUsd),
    akashBaseMonthlyUsd: roundCents(akashMonthlyUsd(svc)),
    lemnisMonthlyUsd,
    bidCapMonthlyUsd,
    bidCapHourlyUsd: floorTo(bidCapMonthlyUsd / HOURS_PER_MONTH, MICRO_USD_PER_USD),
    savedMonthlyUsd: roundCents(awsMonthlyUsd - lemnisMonthlyUsd),
    savedPercent: saved,
    belowTargetSavings: saved < TARGET_SAVINGS_RATIO * 100,
  };
}

function sumUsage(manifest: LemnisManifest, kind: 'egress' | 'from_aws'): number {
  return Object.values(manifest.services).reduce((sum, svc) => sum + toGiB(svc.usage?.[kind] ?? '0Gi'), 0);
}

function floorTo(value: number, unitsPerDollar: number): number {
  return Math.floor(value * unitsPerDollar) / unitsPerDollar;
}

function formatGiB(gib: number): string {
  return gib >= 1 ? `${Number(gib.toFixed(1))} GiB` : `${Math.round(gib * MIB_PER_GIB)} MiB`;
}
