import { GPU_CATALOG, TARGET_SAVINGS_RATIO, formatUsd } from '../pricing/catalog.js';
import { CLOUDS, type CloudId, cloudNames } from '../pricing/clouds.js';
import { findServer } from '../pricing/servers.js';
import { type LemnisManifest, type ServiceManifest, runsOn } from '../schema/manifest.js';
import { andList } from '../words.js';
import type { ProjectSavingsEstimate, ServiceEstimateLine } from './estimator.js';
import { lemnisServiceMonthlyUsd, savedPercent } from './prices.js';

/** Everything a customer should know before trusting the numbers, in plain words. */
export function buildNotes(manifest: LemnisManifest, estimate: ProjectSavingsEstimate): string[] {
  const notes = [
    "LEMNIS prices are estimates until an Akash provider bids. CPU, memory and disk assume twice the default prices in Akash's provider software.",
    commitmentNote(estimate),
    ...sharedServerNotes(manifest),
  ];
  for (const line of estimate.services) {
    const svc = manifest.services[line.service];
    notes.push(...gpuNotes(svc, line, estimate.markupPercent));
    if (line.belowTargetSavings) notes.push(belowTargetNote(svc, line));
  }
  const readFrom = estimate.clouds.filter(({ readBackGiB }) => readBackGiB > 0).map(({ cloud }) => cloud);
  if (readFrom.length > 0) {
    notes.push(`Data your services still read from ${cloudNames(readFrom)} stays on that bill, so it is counted in the LEMNIS column.`);
  }
  return notes;
}

function commitmentNote({ services, clouds, ...totals }: ProjectSavingsEstimate): string {
  const { totalCloudThreeYearMonthlyUsd: committedUsd, totalLemnisMonthlyUsd: lemnisUsd } = totals;
  if (committedUsd === null) return noThreeYearPriceNote(services);
  const names = cloudNames(clouds.map(({ cloud }) => cloud));
  const committed = `With a 3-year commitment and nothing upfront, ${names} would cost ${formatUsd(committedUsd)} a month`;
  if (committedUsd < lemnisUsd) {
    const cheaper = Math.ceil((1 - committedUsd / lemnisUsd) * 100);
    return `${committed}, ${cheaper}% less than LEMNIS. LEMNIS needs no commitment.`;
  }
  return `${committed}. LEMNIS would still save ${savedPercent(committedUsd, lemnisUsd)}%, without a commitment.`;
}

function noThreeYearPriceNote(services: readonly ServiceEstimateLine[]): string {
  const missing = new Map<CloudId, string[]>();
  for (const { cloud, service, cloudThreeYearMonthlyUsd } of services) {
    if (cloudThreeYearMonthlyUsd === null) missing.set(cloud, [...(missing.get(cloud) ?? []), `"${service}"`]);
  }
  const where = andList([...missing].map(([cloud, names]) => `${andList(names)} at ${CLOUDS[cloud].name}`));
  return `We have no 3-year price for ${where}. A commitment usually costs less than the price shown, so ask for one before you decide.`;
}

/** Several containers often share one machine, but each service names its own server. */
function sharedServerNotes(manifest: LemnisManifest): string[] {
  const machines = new Map<string, { cloud: CloudId; services: number }>();
  for (const svc of Object.values(manifest.services)) {
    const { cloud, server } = runsOn(svc);
    const id = server && findServer(cloud, server)?.id;
    if (id) machines.set(id, { cloud, services: (machines.get(id)?.services ?? 0) + 1 });
  }
  return [...machines]
    .filter(([, { services }]) => services > 1)
    .map(
      ([id, { cloud, services }]) =>
        `${services} services run on ${id} today, and each counted as its own machine. If they share one, your ${CLOUDS[cloud].name} bill is lower than shown here.`,
    );
}

function gpuNotes(svc: ServiceManifest, line: ServiceEstimateLine, markupPercent: number): string[] {
  if (!svc.gpu) return [];
  const gpu = GPU_CATALOG[svc.gpu.model];
  const machine = CLOUDS[line.cloud].gpus[svc.gpu.model];
  const { low, high } = gpu.akashHourlyUsd;
  const savedAt = (gpuHourlyUsd: number): number =>
    savedPercent(line.cloudMonthlyUsd, lemnisServiceMonthlyUsd(svc, markupPercent, gpuHourlyUsd));
  const notes = [
    `Recent ${gpu.displayName} offers on Akash ranged from ${formatUsd(low)} to ${formatUsd(high)} an hour, ` +
      `so "${line.service}" saves between ${savedAt(high)}% and ${savedAt(low)}%. Offers above your price limit are refused.`,
  ];
  if (svc.gpu.count % machine.gpus !== 0) {
    notes.push(
      `${CLOUDS[line.cloud].name} rents the ${gpu.displayName} only in machines of ${machine.gpus} (${machine.server}) ` +
        'for longer than a few days. The price here is the share for your GPUs, so a real bill would be higher.',
    );
  }
  return notes;
}

function belowTargetNote(svc: ServiceManifest, line: ServiceEstimateLine): string {
  const target = `"${line.service}" is estimated to save less than ${TARGET_SAVINGS_RATIO * 100}%.`;
  return svc.max_monthly_price === undefined
    ? `${target} LEMNIS would only deploy it if a provider bids below half the ${CLOUDS[line.cloud].name} price, or if you set a higher max_monthly_price.`
    : `${target} Your max_monthly_price of ${formatUsd(svc.max_monthly_price)} is the limit instead.`;
}
