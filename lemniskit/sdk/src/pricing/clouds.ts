/**
 * The clouds LEMNIS is compared with. Everything that differs between them is in this
 * table, so the rest of the code never names one and a new cloud is only more data.
 *
 * Servers and most prices are generated: `npm run prices:refresh -w @lemnis/sdk`.
 * The few entered by hand name their source and the day they were read.
 */
import { andList } from '../words.js';
import { AWS_INSTANCE_ROWS, AWS_PRICES, AWS_PRICES_PUBLISHED } from './aws-prices.generated.js';
import { AZURE_PRICES, AZURE_PRICES_PUBLISHED, AZURE_SERVER_ROWS } from './azure-prices.generated.js';
import type { GpuModel } from './catalog.js';
import { GOOGLE_PRICES, GOOGLE_PRICES_PUBLISHED, GOOGLE_SERVER_ROWS } from './google-prices.generated.js';

export const CLOUD_IDS = ['aws', 'azure', 'google'] as const;
export type CloudId = (typeof CLOUD_IDS)[number];
/** What a service is compared with when its file does not say where it runs. */
export const DEFAULT_CLOUD: CloudId = 'aws';

export interface CloudServer {
  readonly id: string;
  readonly vcpu: number;
  readonly memoryGiB: number;
  readonly hourlyUsd: number;
  /** On the cheapest 3-year commitment with nothing upfront; null when the price list has none. */
  readonly threeYearHourlyUsd: number | null;
  /** Slows down under steady load. */
  readonly burstable: boolean;
  /** Runs images built for ARM, while Akash providers run x86. */
  readonly arm: boolean;
}

/** A price per GiB that holds up to a monthly amount. The last tier has no end. */
export interface TrafficTier {
  readonly upToGiB: number | null;
  readonly perGiB: number;
}

/** The smallest machine a cloud rents a GPU in for longer than a few days. Prices are per GPU. */
export interface GpuMachine {
  readonly server: string;
  readonly gpus: number;
  readonly hourlyUsd: number;
  readonly threeYearHourlyUsd: number | null;
}

/** A service billed by the processor and memory a container asks for, instead of by server. */
export interface ContainerService {
  readonly id: string;
  readonly name: string;
  readonly vcpuHourlyUsd: number;
  readonly gibHourlyUsd: number;
  readonly threeYearVcpuHourlyUsd: number;
  readonly threeYearGibHourlyUsd: number;
  readonly diskGiBHourlyUsd: number;
  readonly freeDiskGiB: number;
}

export interface Cloud {
  readonly id: CloudId;
  readonly name: string;
  /** What this cloud calls its price without a contract. */
  readonly listPrice: string;
  readonly region: string;
  readonly pricesPublished: string;
  /** 2 vCPU and 8 GiB, the size of a small web API. */
  readonly typicalServer: string;
  /** Where a service there usually keeps its data. */
  readonly dataServices: string;
  /** The servers LEMNIS has prices for, in words. */
  readonly families: string;
  /** Put in front of every name in some places, and left out in others. */
  readonly namePrefix?: string;
  /** How the names of its GPU servers start, in small letters. LEMNIS compares those by GPU. */
  readonly gpuServerNames: RegExp;
  readonly servers: readonly CloudServer[];
  readonly containerService?: ContainerService;
  /** The cheapest SSD this cloud sells. */
  readonly diskGiBMonthUsd: number;
  /** Traffic to the internet over the cheapest route this cloud sells, free amount included. */
  readonly internetTiers: readonly TrafficTier[];
  /** Data a service on LEMNIS would still read from this cloud, at its default price and with nothing free. */
  readonly readBackTiers: readonly TrafficTier[];
  readonly gpus: Readonly<Record<GpuModel, GpuMachine>>;
}

const AWS_FREE_TRAFFIC_GIB = 100;
const AWS_FARGATE_FREE_DISK_GIB = 20;

// https://azure.microsoft.com/pricing/details/data-transfers/ (read 2026-12-25)
const AZURE_FREE_TRAFFIC_GIB = 100;
/** "Routing preference: internet", cheaper than Microsoft's own network. */
const AZURE_INTERNET_TIERS: readonly TrafficTier[] = [
  { upToGiB: 10_240, perGiB: 0.08 },
  { upToGiB: 51_200, perGiB: 0.065 },
  { upToGiB: 153_600, perGiB: 0.06 },
  { upToGiB: null, perGiB: 0.04 },
];
const AZURE_DEFAULT_TIERS: readonly TrafficTier[] = [
  { upToGiB: 10_240, perGiB: 0.087 },
  { upToGiB: 51_200, perGiB: 0.083 },
  { upToGiB: 153_600, perGiB: 0.07 },
  { upToGiB: null, perGiB: 0.05 },
];
/** Premium SSD v2. https://www.lucidity.cloud/blog/azure-disk-pricing (read 2026-12-25) */
const AZURE_DISK_GIB_MONTH_USD = 0.0803;

/** Standard Tier, cheaper than the default. https://cloud.google.com/network-tiers/pricing (read 2026-12-25) */
const GOOGLE_INTERNET_TIERS: readonly TrafficTier[] = [
  { upToGiB: 200, perGiB: 0 },
  { upToGiB: 10_240, perGiB: 0.085 },
  { upToGiB: 153_600, perGiB: 0.065 },
  { upToGiB: null, perGiB: 0.045 },
];
/** Hyperdisk Balanced. https://cloud.google.com/compute/disks-image-pricing (read 2026-12-25) */
const GOOGLE_DISK_GIB_MONTH_USD = 0.08;

export const CLOUDS: Readonly<Record<CloudId, Cloud>> = {
  aws: {
    id: 'aws',
    name: 'AWS',
    listPrice: 'on demand',
    region: 'us-east-1',
    pricesPublished: AWS_PRICES_PUBLISHED,
    typicalServer: 'm7i.large',
    dataServices: 'RDS, S3',
    families: 'the C, M, R and T families up to 64 vCPU, and fargate',
    gpuServerNames: /^[gp]/,
    servers: toServers(AWS_INSTANCE_ROWS, { burstable: /^t\d/, arm: /^[a-z]+\d+g/ }),
    containerService: {
      id: 'fargate',
      name: 'AWS Fargate',
      vcpuHourlyUsd: AWS_PRICES.fargate.vcpuHourly,
      gibHourlyUsd: AWS_PRICES.fargate.gibHourly,
      threeYearVcpuHourlyUsd: AWS_PRICES.fargate.threeYearVcpuHourly,
      threeYearGibHourlyUsd: AWS_PRICES.fargate.threeYearGibHourly,
      diskGiBHourlyUsd: AWS_PRICES.fargate.storageGibHourly,
      freeDiskGiB: AWS_FARGATE_FREE_DISK_GIB,
    },
    diskGiBMonthUsd: AWS_PRICES.gp3GibMonth,
    internetTiers: afterFree(AWS_FREE_TRAFFIC_GIB, AWS_PRICES.egressTiers),
    readBackTiers: AWS_PRICES.egressTiers,
    gpus: perGpu(AWS_PRICES.gpus),
  },
  azure: {
    id: 'azure',
    name: 'Azure',
    listPrice: 'pay as you go',
    region: 'East US',
    pricesPublished: AZURE_PRICES_PUBLISHED,
    typicalServer: 'D2as_v5',
    dataServices: 'Azure SQL, Blob Storage',
    families: 'the A, B, D, E and F series up to 64 vCPU',
    namePrefix: 'Standard_',
    gpuServerNames: /^n/,
    servers: toServers(AZURE_SERVER_ROWS, { burstable: /^B/, arm: /^[A-Z]+\d+p/ }),
    diskGiBMonthUsd: AZURE_DISK_GIB_MONTH_USD,
    internetTiers: afterFree(AZURE_FREE_TRAFFIC_GIB, AZURE_INTERNET_TIERS),
    readBackTiers: AZURE_DEFAULT_TIERS,
    gpus: perGpu(AZURE_PRICES.gpus),
  },
  google: {
    id: 'google',
    name: 'Google Cloud',
    listPrice: 'on demand',
    region: 'us-central1',
    pricesPublished: GOOGLE_PRICES_PUBLISHED,
    typicalServer: 'e2-standard-2',
    dataServices: 'Cloud SQL, Cloud Storage',
    families: 'the C, E, N and T series up to 64 vCPU',
    gpuServerNames: /^(?:a|g[2-9])/,
    servers: toServers(GOOGLE_SERVER_ROWS, { burstable: /^(?:e2-(?:micro|small|medium)|f1|g1)/, arm: /^(?:t2a|c4a|n4a)-/ }),
    diskGiBMonthUsd: GOOGLE_DISK_GIB_MONTH_USD,
    internetTiers: GOOGLE_INTERNET_TIERS,
    readBackTiers: GOOGLE_PRICES.premiumEgressTiers,
    gpus: perGpu(GOOGLE_PRICES.gpus),
  },
};

/** "AWS", or "AWS and Azure" for a project that runs on both. */
export function cloudNames(ids: readonly CloudId[]): string {
  return andList(ids.map((id) => CLOUDS[id].name));
}

/** What to call a price without a contract. Across clouds that disagree, Azure's words are the plainest. */
export function listPriceName(ids: readonly CloudId[]): string {
  const names = new Set(ids.map((id) => CLOUDS[id].listPrice));
  return names.size === 1 ? [...names][0] : CLOUDS.azure.listPrice;
}

type ServerRow = readonly [id: string, vcpu: number, memoryGiB: number, hourlyUsd: number, threeYearHourlyUsd: number | null];

function toServers(rows: readonly ServerRow[], is: { burstable: RegExp; arm: RegExp }): CloudServer[] {
  return rows.map(([id, vcpu, memoryGiB, hourlyUsd, threeYearHourlyUsd]) => ({
    id,
    vcpu,
    memoryGiB,
    hourlyUsd,
    threeYearHourlyUsd,
    burstable: is.burstable.test(id),
    arm: is.arm.test(id),
  }));
}

/** Price lists start counting after the free amount; people count from zero. */
function afterFree(freeGiB: number, tiers: readonly TrafficTier[]): TrafficTier[] {
  const shifted = tiers.map(({ upToGiB, perGiB }) => ({ upToGiB: upToGiB === null ? null : upToGiB + freeGiB, perGiB }));
  return [{ upToGiB: freeGiB, perGiB: 0 }, ...shifted];
}

interface GpuPriceRow {
  readonly instance: string;
  readonly gpus: number;
  readonly machineHourly: number;
  readonly threeYearMachineHourly: number | null;
}

function perGpu(machines: Readonly<Record<GpuModel, GpuPriceRow>>): Record<GpuModel, GpuMachine> {
  const share = ({ instance, gpus, machineHourly, threeYearMachineHourly }: GpuPriceRow): GpuMachine => ({
    server: instance,
    gpus,
    hourlyUsd: machineHourly / gpus,
    threeYearHourlyUsd: threeYearMachineHourly && threeYearMachineHourly / gpus,
  });
  return { h100: share(machines.h100), a100: share(machines.a100) };
}
