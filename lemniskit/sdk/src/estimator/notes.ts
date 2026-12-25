import { GPU_CATALOG, TARGET_SAVINGS_RATIO, formatUsd } from '../pricing/catalog.js';
import { CLOUDS } from '../pricing/clouds.js';
import { isContainerService } from '../pricing/servers.js';
import type { LemnisManifest, ServiceManifest } from '../schema/manifest.js';
import type { ProjectSavingsEstimate, ServiceEstimateLine } from './estimator.js';
import { lemnisServiceMonthlyUsd, savedPercent } from './prices.js';

/** Everything a customer should know before trusting the numbers, in plain words. */
export function buildNotes(manifest: LemnisManifest, estimate: ProjectSavingsEstimate): string[] {
  const notes = [
    "LEMNIS prices are estimates until an Akash provider bids. CPU, memory and disk assume twice the default prices in Akash's provider software.",
    commitmentNote(estimate),
    ...sharedInstanceNotes(manifest),
  ];
  for (const line of estimate.services) {
    const svc = manifest.services[line.service];
    notes.push(...gpuNotes(svc, line, estimate.markupPercent));
    if (line.belowTargetSavings) notes.push(belowTargetNote(svc, line));
  }
  if (estimate.fromAwsGiB > 0) {
    notes.push('Data your services still pull out of AWS (usage.from_aws) stays on your AWS bill, so it is counted in the LEMNIS column.');
  }
  return notes;
}

function commitmentNote({ totalAwsThreeYearMonthlyUsd: aws, totalLemnisMonthlyUsd: lemnis }: ProjectSavingsEstimate): string {
  const committed = `With a 3-year commitment and nothing upfront, AWS would cost ${formatUsd(aws)} a month`;
  if (aws < lemnis) {
    const cheaper = Math.ceil((1 - aws / lemnis) * 100);
    return `${committed}, ${cheaper}% less than LEMNIS. LEMNIS needs no commitment.`;
  }
  return `${committed}. LEMNIS would still save ${savedPercent(aws, lemnis)}%, without a commitment.`;
}

/** Several containers often share one machine, but each service names its own baseline. */
function sharedInstanceNotes(manifest: LemnisManifest): string[] {
  const services = new Map<string, number>();
  for (const { today } of Object.values(manifest.services)) {
    const id = today?.aws.toLowerCase().trim();
    if (id && !isContainerService('aws', id)) services.set(id, (services.get(id) ?? 0) + 1);
  }
  return [...services]
    .filter(([, count]) => count > 1)
    .map(
      ([id, count]) =>
        `${count} services run on ${id} today, and each counted as its own machine. If they share one, your AWS bill is lower than shown here.`,
    );
}

function gpuNotes(svc: ServiceManifest, line: ServiceEstimateLine, markupPercent: number): string[] {
  if (!svc.gpu) return [];
  const gpu = GPU_CATALOG[svc.gpu.model];
  const machine = CLOUDS.aws.gpus[svc.gpu.model];
  const { low, high } = gpu.akashHourlyUsd;
  const savedAt = (gpuHourlyUsd: number): number =>
    savedPercent(line.awsMonthlyUsd, lemnisServiceMonthlyUsd(svc, markupPercent, gpuHourlyUsd));
  const notes = [
    `Recent ${gpu.displayName} offers on Akash ranged from ${formatUsd(low)} to ${formatUsd(high)} an hour, ` +
      `so "${line.service}" saves between ${savedAt(high)}% and ${savedAt(low)}%. Offers above your price limit are refused.`,
  ];
  if (svc.gpu.count % machine.gpus !== 0) {
    notes.push(
      `AWS only rents the ${gpu.displayName} in machines of ${machine.gpus} (${machine.server}). ` +
        'The AWS price here is the share for your GPUs, so a real AWS bill would be higher.',
    );
  }
  return notes;
}

function belowTargetNote(svc: ServiceManifest, line: ServiceEstimateLine): string {
  const target = `"${line.service}" is estimated to save less than ${TARGET_SAVINGS_RATIO * 100}%.`;
  return svc.max_monthly_price === undefined
    ? `${target} LEMNIS would only deploy it if a provider bids below half the AWS price, or if you set a higher max_monthly_price.`
    : `${target} Your max_monthly_price of ${formatUsd(svc.max_monthly_price)} is the limit instead.`;
}
