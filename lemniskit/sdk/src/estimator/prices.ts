import { FARGATE, type AwsInstance, cheapestAwsFit, findAwsInstance, unknownInstanceMessage } from '../pricing/aws-instances.js';
import {
  AKASH_DEFAULT_RATES,
  AKASH_SAFETY_FACTOR,
  AWS_FARGATE_FREE_DISK_GIB,
  AWS_PRICES,
  GPU_CATALOG,
  HOURS_PER_MONTH,
} from '../pricing/catalog.js';
import { type ServiceManifest, parseSizeToMiB } from '../schema/manifest.js';

export const MIB_PER_GIB = 1024;
const CENTS_PER_USD = 100;

export interface Size {
  vcpu: number;
  memoryGiB: number;
  storageGiB: number;
}

export interface AwsBaseline {
  label: string;
  hourlyUsd: number;
  threeYearHourlyUsd: number;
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

/** What the customer pays AWS for one service, or would pay for the cheapest instance that fits. */
export function awsBaseline(name: string, svc: ServiceManifest, size: Size): AwsBaseline {
  const diskMonthlyUsd = size.storageGiB * AWS_PRICES.gp3GibMonth;
  if (svc.gpu) return { ...awsGpuBaseline(svc.gpu), diskMonthlyUsd };
  if (!svc.today) {
    return { ...awsInstanceBaseline(cheapestAwsFit(size.vcpu, size.memoryGiB), 'cheapest fit'), diskMonthlyUsd };
  }
  if (svc.today.aws.toLowerCase().trim() === FARGATE) return awsFargateBaseline(size);
  const instance = findAwsInstance(svc.today.aws);
  // Substituting a guess would misstate the customer's real bill.
  if (!instance) throw new Error(`service "${name}": ${unknownInstanceMessage(svc.today.aws)}`);
  return { ...awsInstanceBaseline(instance, 'runs today'), diskMonthlyUsd };
}

function awsInstanceBaseline(instance: AwsInstance, reason: string): Omit<AwsBaseline, 'diskMonthlyUsd'> {
  return {
    label: `${instance.id} (${reason})`,
    hourlyUsd: instance.hourlyUsd,
    threeYearHourlyUsd: instance.threeYearHourlyUsd,
  };
}

function awsGpuBaseline({ model, count }: NonNullable<ServiceManifest['gpu']>): Omit<AwsBaseline, 'diskMonthlyUsd'> {
  const gpu = GPU_CATALOG[model];
  const sharesMachine = count < gpu.awsGpusPerMachine;
  return {
    label: `${count}x ${gpu.displayName} (${sharesMachine ? 'share of ' : ''}${gpu.awsInstance})`,
    hourlyUsd: gpu.awsHourlyUsd * count,
    threeYearHourlyUsd: gpu.awsThreeYearHourlyUsd * count,
  };
}

function awsFargateBaseline({ vcpu, memoryGiB, storageGiB }: Size): AwsBaseline {
  const { fargate } = AWS_PRICES;
  const billedDiskGiB = Math.max(0, storageGiB - AWS_FARGATE_FREE_DISK_GIB);
  return {
    label: 'AWS Fargate (runs today)',
    hourlyUsd: vcpu * fargate.vcpuHourly + memoryGiB * fargate.gibHourly,
    threeYearHourlyUsd: vcpu * fargate.threeYearVcpuHourly + memoryGiB * fargate.threeYearGibHourly,
    diskMonthlyUsd: billedDiskGiB * fargate.storageGibHourly * HOURS_PER_MONTH,
  };
}

/** AWS internet traffic at its volume tiers. */
export function awsEgressUsd(billableGiB: number): number {
  let usd = 0;
  let tierStart = 0;
  for (const { upToGiB, perGiB } of AWS_PRICES.egressTiers) {
    const tierEnd = upToGiB ?? Number.POSITIVE_INFINITY;
    usd += Math.max(0, Math.min(billableGiB, tierEnd) - tierStart) * perGiB;
    tierStart = tierEnd;
  }
  return usd;
}

export function sizeOf(svc: ServiceManifest): Size {
  return { vcpu: svc.cpu, memoryGiB: toGiB(svc.memory), storageGiB: toGiB(svc.storage) };
}

export function toGiB(size: string): number {
  return parseSizeToMiB(size) / MIB_PER_GIB;
}

/** Whole percent saved, rounded down so a saving is never overstated. */
export function savedPercent(awsUsd: number, lemnisUsd: number): number {
  const FLOAT_NOISE = 1e-9;
  return awsUsd > 0 ? Math.floor((1 - lemnisUsd / awsUsd) * 100 + FLOAT_NOISE) : 0;
}

export function roundCents(value: number): number {
  return Math.round(value * CENTS_PER_USD) / CENTS_PER_USD;
}
