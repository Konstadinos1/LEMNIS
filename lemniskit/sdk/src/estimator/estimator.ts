import {
  AKASH_PRICES_CHECKED_AT,
  DEFAULT_MARKUP_PERCENT,
  GPU_CATALOG,
  HOURS_PER_MONTH,
  MAX_MARKUP_PERCENT,
  MICRO_USD_PER_USD,
  TARGET_SAVINGS_RATIO,
} from '../pricing/catalog.js';
import { CLOUDS, CLOUD_IDS, type CloudId } from '../pricing/clouds.js';
import { type LemnisManifest, MIB_PER_GIB, type ServiceManifest, readBackGiB, runsOn, toGiB } from '../schema/manifest.js';
import { buildNotes } from './notes.js';
import {
  akashMonthlyUsd,
  cloudBaseline,
  lemnisServiceMonthlyUsd,
  roundCents,
  savedPercent,
  sizeOf,
  trafficUsd,
} from './prices.js';

const CENTS_PER_USD = 100;

export interface ServiceEstimateLine {
  service: string;
  specSummary: string;
  /** Where it runs today, and what it is compared with there. */
  cloud: CloudId;
  baselineLabel: string;
  cloudMonthlyUsd: number;
  /** The same on the cloud's cheapest 3-year commitment with nothing upfront; null when its price list has none. */
  cloudThreeYearMonthlyUsd: number | null;
  akashBaseMonthlyUsd: number;
  lemnisMonthlyUsd: number;
  /** The most the customer will pay; a provider bid above it is refused. */
  bidCapMonthlyUsd: number;
  bidCapHourlyUsd: number;
  savedMonthlyUsd: number;
  savedPercent: number;
  belowTargetSavings: boolean;
}

/** What is billed for a whole cloud account: all services there share its free traffic. */
export interface CloudTraffic {
  cloud: CloudId;
  pricesPublished: string;
  egressGiB: number;
  egressMonthlyUsd: number;
  /** Data still read from this cloud after moving. The customer keeps paying it there. */
  readBackGiB: number;
  readBackMonthlyUsd: number;
}

export interface ProjectSavingsEstimate {
  project: string;
  region?: string;
  akashPricesCheckedAt: string;
  markupPercent: number;
  services: ServiceEstimateLine[];
  /** One entry for each cloud the project runs on today. */
  clouds: CloudTraffic[];
  totalCloudMonthlyUsd: number;
  /** null when one of the services has no 3-year price, because a partial total would mislead. */
  totalCloudThreeYearMonthlyUsd: number | null;
  totalLemnisMonthlyUsd: number;
  totalSavedMonthlyUsd: number;
  totalSavedPercent: number;
  notes: string[];
}

/**
 * Compare what a project costs where it runs today with an estimate of what it would
 * cost on LEMNIS: Akash's price, plus the markup, plus traffic still paid to that cloud.
 */
export function estimateProjectSavings(
  manifest: LemnisManifest,
  markupPercent: number = DEFAULT_MARKUP_PERCENT,
): ProjectSavingsEstimate {
  if (!(markupPercent >= 0 && markupPercent <= MAX_MARKUP_PERCENT)) {
    throw new Error(`Markup must be between 0% and ${MAX_MARKUP_PERCENT}% (protocol ceiling).`);
  }
  const services = Object.entries(manifest.services).map(([name, svc]) => estimateService(name, svc, markupPercent));
  const clouds = CLOUD_IDS.filter((id) => services.some(({ cloud }) => cloud === id)).map((id) => trafficOf(id, manifest));
  const egressUsd = sum(clouds, (traffic) => traffic.egressMonthlyUsd);
  const threeYearUsd = sum(services, (line) => line.cloudThreeYearMonthlyUsd ?? Number.NaN);

  const totalCloudMonthlyUsd = roundCents(sum(services, (line) => line.cloudMonthlyUsd) + egressUsd);
  const totalLemnisMonthlyUsd = roundCents(
    sum(services, (line) => line.lemnisMonthlyUsd) + sum(clouds, (traffic) => traffic.readBackMonthlyUsd),
  );
  const estimate: ProjectSavingsEstimate = {
    project: manifest.project,
    region: manifest.region,
    akashPricesCheckedAt: AKASH_PRICES_CHECKED_AT,
    markupPercent,
    services,
    clouds,
    totalCloudMonthlyUsd,
    totalCloudThreeYearMonthlyUsd: Number.isNaN(threeYearUsd) ? null : roundCents(threeYearUsd + egressUsd),
    totalLemnisMonthlyUsd,
    totalSavedMonthlyUsd: roundCents(totalCloudMonthlyUsd - totalLemnisMonthlyUsd),
    totalSavedPercent: savedPercent(totalCloudMonthlyUsd, totalLemnisMonthlyUsd),
    notes: [],
  };
  return { ...estimate, notes: buildNotes(manifest, estimate) };
}

function estimateService(name: string, svc: ServiceManifest, markupPercent: number): ServiceEstimateLine {
  const size = sizeOf(svc);
  const { label, hourlyUsd, threeYearHourlyUsd, diskMonthlyUsd } = cloudBaseline(name, svc, size);
  const monthly = (hourly: number): number => roundCents(hourly * HOURS_PER_MONTH + diskMonthlyUsd);
  const cloudMonthlyUsd = monthly(hourlyUsd);
  const lemnisMonthlyUsd = lemnisServiceMonthlyUsd(svc, markupPercent);
  // Rounded down, so the limit is never above half the cloud price.
  const bidCapMonthlyUsd = svc.max_monthly_price ?? floorTo(cloudMonthlyUsd * TARGET_SAVINGS_RATIO, CENTS_PER_USD);
  const saved = savedPercent(cloudMonthlyUsd, lemnisMonthlyUsd);
  const gpuTag = svc.gpu ? ` · ${svc.gpu.count}x ${GPU_CATALOG[svc.gpu.model].displayName}` : '';

  return {
    service: name,
    specSummary: `${size.vcpu} vCPU · ${formatGiB(size.memoryGiB)} · ${formatGiB(size.storageGiB)}${gpuTag}`,
    cloud: runsOn(svc).cloud,
    baselineLabel: label,
    cloudMonthlyUsd,
    cloudThreeYearMonthlyUsd: threeYearHourlyUsd === null ? null : monthly(threeYearHourlyUsd),
    akashBaseMonthlyUsd: roundCents(akashMonthlyUsd(svc)),
    lemnisMonthlyUsd,
    bidCapMonthlyUsd,
    bidCapHourlyUsd: floorTo(bidCapMonthlyUsd / HOURS_PER_MONTH, MICRO_USD_PER_USD),
    savedMonthlyUsd: roundCents(cloudMonthlyUsd - lemnisMonthlyUsd),
    savedPercent: saved,
    belowTargetSavings: saved < TARGET_SAVINGS_RATIO * 100,
  };
}

function trafficOf(cloud: CloudId, manifest: LemnisManifest): CloudTraffic {
  const { internetTiers, readBackTiers, pricesPublished } = CLOUDS[cloud];
  const services = Object.values(manifest.services).filter((svc) => runsOn(svc).cloud === cloud);
  const egressGiB = sum(services, (svc) => toGiB(svc.usage?.egress ?? '0Gi'));
  const readBack = sum(services, readBackGiB);
  return {
    cloud,
    pricesPublished,
    egressGiB: Math.round(egressGiB),
    egressMonthlyUsd: roundCents(trafficUsd(internetTiers, egressGiB)),
    readBackGiB: Math.round(readBack),
    readBackMonthlyUsd: roundCents(trafficUsd(readBackTiers, readBack)),
  };
}

function sum<T>(items: readonly T[], amountOf: (item: T) => number): number {
  return items.reduce((total, item) => total + amountOf(item), 0);
}

function floorTo(value: number, unitsPerDollar: number): number {
  return Math.floor(value * unitsPerDollar) / unitsPerDollar;
}

function formatGiB(gib: number): string {
  return gib >= 1 ? `${Number(gib.toFixed(1))} GiB` : `${Math.round(gib * MIB_PER_GIB)} MiB`;
}
