import {
  AKASH_DEFAULT_RATES,
  AKASH_SAFETY_FACTOR,
  GPU_CATALOG,
  HOURS_PER_MONTH,
} from '../pricing/catalog.js';
import {
  CLOUDS,
  type CloudServer,
  type ContainerService,
  type GpuMachine,
  type TrafficTier,
} from '../pricing/clouds.js';
import { cheapestFit, findServer, isContainerService, unknownServerMessage } from '../pricing/servers.js';
import { type ServiceManifest, runsOn, toGiB } from '../schema/manifest.js';

const CENTS_PER_USD = 100;

export interface Size {
  vcpu: number;
  memoryGiB: number;
  storageGiB: number;
}

/** What a service costs where it runs today. */
export interface Baseline {
  label: string;
  hourlyUsd: number;
  /** null when the price list has no 3-year price for it. */
  threeYearHourlyUsd: number | null;
  diskMonthlyUsd: number;
}

/** The LEMNIS price of one service, optionally at another GPU price than the typical one. */
export function lemnisServiceMonthlyUsd(svc: ServiceManifest, markupPercent: number, gpuHourlyUsd?: number): number {
  return roundCents(akashMonthlyUsd(svc, gpuHourlyUsd) * (1 + markupPercent / 100));
}

export function akashMonthlyUsd(svc: ServiceManifest, gpuHourlyUsd?: number): number {
  const { vcpu, memoryGiB, storageGiB } = sizeOf(svc);
  const atDefaultPrices =
    vcpu * AKASH_DEFAULT_RATES.vcpuMonthUsd +
    memoryGiB * AKASH_DEFAULT_RATES.memoryGiBMonthUsd +
    storageGiB * AKASH_DEFAULT_RATES.storageGiBMonthUsd;
  const gpuHourly = svc.gpu ? svc.gpu.count * (gpuHourlyUsd ?? GPU_CATALOG[svc.gpu.model].akashHourlyUsd.typical) : 0;
  return atDefaultPrices * AKASH_SAFETY_FACTOR + gpuHourly * HOURS_PER_MONTH;
}

/** What the customer pays their cloud for one service, or would pay for the cheapest server that fits. */
export function cloudBaseline(name: string, svc: ServiceManifest, size: Size): Baseline {
  const { cloud, server } = runsOn(svc);
  const { containerService, diskGiBMonthUsd, gpus } = CLOUDS[cloud];
  const diskMonthlyUsd = size.storageGiB * diskGiBMonthUsd;
  if (svc.gpu) return { ...gpuBaseline(svc.gpu, gpus[svc.gpu.model]), diskMonthlyUsd };
  if (server === undefined) {
    return { ...serverBaseline(cheapestFit(cloud, size.vcpu, size.memoryGiB), 'cheapest fit'), diskMonthlyUsd };
  }
  if (containerService && isContainerService(cloud, server)) return containerBaseline(containerService, size);
  const known = findServer(cloud, server);
  // Substituting a guess would misstate the customer's real bill.
  if (!known) throw new Error(`service "${name}": ${unknownServerMessage(cloud, server)}`);
  return { ...serverBaseline(known, 'runs today'), diskMonthlyUsd };
}

function serverBaseline(server: CloudServer, reason: string): Omit<Baseline, 'diskMonthlyUsd'> {
  return {
    label: `${server.id} (${reason})`,
    hourlyUsd: server.hourlyUsd,
    threeYearHourlyUsd: server.threeYearHourlyUsd,
  };
}

function gpuBaseline(
  { model, count }: NonNullable<ServiceManifest['gpu']>,
  machine: GpuMachine,
): Omit<Baseline, 'diskMonthlyUsd'> {
  const sharesMachine = count < machine.gpus;
  return {
    label: `${count}x ${GPU_CATALOG[model].displayName} (${sharesMachine ? 'share of ' : ''}${machine.server})`,
    hourlyUsd: machine.hourlyUsd * count,
    threeYearHourlyUsd: machine.threeYearHourlyUsd === null ? null : machine.threeYearHourlyUsd * count,
  };
}

function containerBaseline(service: ContainerService, { vcpu, memoryGiB, storageGiB }: Size): Baseline {
  const billedDiskGiB = Math.max(0, storageGiB - service.freeDiskGiB);
  return {
    label: `${service.name} (runs today)`,
    hourlyUsd: vcpu * service.vcpuHourlyUsd + memoryGiB * service.gibHourlyUsd,
    threeYearHourlyUsd: vcpu * service.threeYearVcpuHourlyUsd + memoryGiB * service.threeYearGibHourlyUsd,
    diskMonthlyUsd: billedDiskGiB * service.diskGiBHourlyUsd * HOURS_PER_MONTH,
  };
}

/** Traffic at a cloud's volume prices. */
export function trafficUsd(tiers: readonly TrafficTier[], gib: number): number {
  let usd = 0;
  let tierStart = 0;
  for (const { upToGiB, perGiB } of tiers) {
    const tierEnd = upToGiB ?? Number.POSITIVE_INFINITY;
    usd += Math.max(0, Math.min(gib, tierEnd) - tierStart) * perGiB;
    tierStart = tierEnd;
  }
  return usd;
}

export function sizeOf(svc: ServiceManifest): Size {
  return { vcpu: svc.cpu, memoryGiB: toGiB(svc.memory), storageGiB: toGiB(svc.storage) };
}

/** Whole percent saved, rounded down so a saving is never overstated. */
export function savedPercent(cloudUsd: number, lemnisUsd: number): number {
  const FLOAT_NOISE = 1e-9;
  return cloudUsd > 0 ? Math.floor((1 - lemnisUsd / cloudUsd) * 100 + FLOAT_NOISE) : 0;
}

export function roundCents(value: number): number {
  return Math.round(value * CENTS_PER_USD) / CENTS_PER_USD;
}
