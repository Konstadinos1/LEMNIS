/**
 * Stands in for the parts the demo does not have: Akash's auction, and the bridge
 * that reports its outcome. Prices come from the estimator, so the demo and the
 * calculator always agree.
 */
import {
  HOURS_PER_MONTH,
  estimateProjectSavings,
  formatUsd,
  microUsdToUsd,
  parseLemnisYaml,
  parseSizeToMiB,
  usdToMicroUsd,
} from '@lemnis/sdk';
import type { DeploymentRecord } from './protocol28Store';

const DEFAULT_REGION = 'us-east';
const HIGH_BID_FACTOR = 1.18;

/** What one service of a manifest asks for, and the bid it is likely to get. */
export interface ServiceQuote {
  request: Pick<
    DeploymentRecord,
    | 'project'
    | 'service'
    | 'image'
    | 'cpuMilli'
    | 'memoryMiB'
    | 'storageMiB'
    | 'gpuCount'
    | 'region'
    | 'cloud'
    | 'cloudHourlyMicroUsd'
    | 'maxHourlyMicroUsd'
    | 'acceptSmallerSaving'
  >;
  isPublic: boolean;
  likelyBidMicroUsd: number;
}

/** Throws a readable error when the manifest is not valid. */
export function quoteManifest(yaml: string, markupPercent: number): ServiceQuote[] {
  const { manifest } = parseLemnisYaml(yaml);
  const { services } = estimateProjectSavings(manifest, markupPercent);
  return services.map((line) => {
    const svc = manifest.services[line.service];
    const cloudHourlyMicroUsd = hourlyMicroUsd(line.cloudMonthlyUsd);
    const maxHourlyMicroUsd = Number(usdToMicroUsd(line.bidCapHourlyUsd));
    return {
      request: {
        project: manifest.project,
        service: line.service,
        image: svc.image,
        cpuMilli: Math.round(svc.cpu * 1000),
        memoryMiB: parseSizeToMiB(svc.memory),
        storageMiB: parseSizeToMiB(svc.storage),
        gpuCount: svc.gpu?.count ?? 0,
        region: manifest.region ?? DEFAULT_REGION,
        cloud: line.cloud,
        cloudHourlyMicroUsd,
        maxHourlyMicroUsd,
        // Only max_monthly_price in the manifest can lift the limit above half.
        acceptSmallerSaving: maxHourlyMicroUsd * 2 > cloudHourlyMicroUsd,
      },
      isPublic: svc.expose.some((port) => !port.to?.length),
      likelyBidMicroUsd: hourlyMicroUsd(line.lemnisMonthlyUsd),
    };
  });
}

export function bidAboveLimit({ request }: ServiceQuote): number {
  return Math.round(request.maxHourlyMicroUsd * HIGH_BID_FACTOR);
}

/** Run the best bid if it is within the customer's limit, otherwise run nothing. */
export function settleAuction(
  { request, isPublic }: ServiceQuote,
  id: string,
  owner: string,
  now: number,
  bestBidMicroUsd: number,
): DeploymentRecord {
  const accepted = bestBidMicroUsd <= request.maxHourlyMicroUsd;
  return {
    ...request,
    id,
    owner,
    target: 'akash',
    actualHourlyMicroUsd: accepted ? bestBidMicroUsd : null,
    providerUri: accepted && isPublic ? `https://${request.service}.${request.project}.example` : null,
    providerName: accepted ? `Sample provider (${request.region})` : null,
    state: accepted ? 'active' : 'failed',
    lastError: accepted
      ? null
      : `No bid below your limit. The best was ${perMonth(bestBidMicroUsd)} a month; your limit is ${perMonth(request.maxHourlyMicroUsd)}.`,
    createdAt: now,
    updatedAt: now,
  };
}

function hourlyMicroUsd(monthlyUsd: number): number {
  return Number(usdToMicroUsd(monthlyUsd / HOURS_PER_MONTH));
}

function perMonth(hourly: number): string {
  return formatUsd(microUsdToUsd(hourly) * HOURS_PER_MONTH);
}
