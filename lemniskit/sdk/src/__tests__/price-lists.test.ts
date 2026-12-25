import { describe, expect, it } from 'vitest';
import { AWS_INSTANCE_ROWS, AWS_PRICES_PUBLISHED } from '../pricing/aws-prices.generated.js';
import { AZURE_PRICES, AZURE_PRICES_PUBLISHED, AZURE_SERVER_ROWS } from '../pricing/azure-prices.generated.js';
import { GOOGLE_PRICES, GOOGLE_PRICES_PUBLISHED, GOOGLE_SERVER_ROWS } from '../pricing/google-prices.generated.js';

const HOURS = 730;
const MAX_VCPU = 64;

type Row = readonly [id: string, vcpu: number, memoryGiB: number, hourlyUsd: number, threeYearHourlyUsd: number | null];

function perMonth(rows: readonly Row[], name: string) {
  const [, vcpu, memoryGiB, hourly, threeYear] = rows.find(([id]) => id === name)!;
  const month = (usd: number | null) => usd && Number((usd * HOURS).toFixed(2));
  return { vcpu, memoryGiB, monthly: month(hourly), threeYear: month(threeYear) };
}

// Machines with GPUs, a built-in data disk, or a size nobody else can order.
const NOT_ORDINARY = {
  AWS: /^[^cmrt]|metal|^\w\dg?\w*[dn]\./,
  Azure: /^Standard|^[^ABDEF]|\d[a-z]*d|\d-\d|Promo/,
  Google: /lssd|metal|custom|^(?:a\d|g[2-9])/,
};

describe.each([
  ['AWS', AWS_PRICES_PUBLISHED, AWS_INSTANCE_ROWS],
  ['Azure', AZURE_PRICES_PUBLISHED, AZURE_SERVER_ROWS],
  ['Google', GOOGLE_PRICES_PUBLISHED, GOOGLE_SERVER_ROWS],
] as const)("%s's price list", (cloud, published, rows) => {
  it('covers the ordinary servers up to 64 vCPU, each once and with a believable price', () => {
    expect(published).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(rows.length).toBeGreaterThan(150);
    expect(new Set(rows.map(([id]) => id.toLowerCase())).size).toBe(rows.length);
    for (const [id, vcpu, memoryGiB, hourly, threeYear] of rows) {
      expect(id).not.toMatch(NOT_ORDINARY[cloud]);
      expect(vcpu, id).toBeLessThanOrEqual(MAX_VCPU);
      expect(memoryGiB, id).toBeGreaterThan(0);
      expect(hourly, id).toBeGreaterThan(0);
      if (threeYear !== null) expect(threeYear, id).toBeLessThan(hourly);
    }
  });
});

it("AWS's prices come from Amazon's own list", () => {
  expect(perMonth(AWS_INSTANCE_ROWS, 'm7i.large')).toEqual({ vcpu: 2, memoryGiB: 8, monthly: 73.58, threeYear: 33.38 });
});

describe("Azure's prices", () => {
  it('are those of the servers people know from their bill', () => {
    // Three years of a D2as v5 cost $893 in total, which is $24.81 a month.
    expect(perMonth(AZURE_SERVER_ROWS, 'D2as_v5')).toEqual({ vcpu: 2, memoryGiB: 8, monthly: 62.78, threeYear: 24.81 });
    for (const id of ['B2ms', 'DS2_v2', 'D2s_v3', 'E4s_v5', 'F2s_v2']) expect(perMonth(AZURE_SERVER_ROWS, id).monthly).toBeGreaterThan(0);
  });

  it('take the savings plan for older servers, which Microsoft sells no reservation for', () => {
    expect(perMonth(AZURE_SERVER_ROWS, 'D2s_v3').threeYear).toBe(32.94); // 0.04512 an hour
    expect(AZURE_SERVER_ROWS.filter(([, , , , threeYear]) => threeYear === null)).toEqual([]);
  });

  it('include the servers that came after v5', () => {
    expect(perMonth(AZURE_SERVER_ROWS, 'D2as_v6')).toEqual({ vcpu: 2, memoryGiB: 8, monthly: 66.28, threeYear: 25.19 });
    expect(perMonth(AZURE_SERVER_ROWS, 'E4s_v6')).toMatchObject({ vcpu: 4, memoryGiB: 32 });
    expect(perMonth(AZURE_SERVER_ROWS, 'F2als_v7')).toMatchObject({ vcpu: 2, memoryGiB: 4 });
  });

  it('take each GPU from the machine that holds just one', () => {
    expect(AZURE_PRICES.gpus.h100).toMatchObject({ instance: 'NC40ads_H100_v5', gpus: 1, machineHourly: 6.98 });
    expect(AZURE_PRICES.gpus.h100.threeYearMachineHourly).toBeCloseTo(3.839, 3); // $100,889 for three years
    expect(AZURE_PRICES.gpus.a100).toMatchObject({ instance: 'NC24ads_A100_v4', gpus: 1, machineHourly: 3.673 });
    expect(AZURE_PRICES.gpus.a100.threeYearMachineHourly).toBeCloseTo(1.363, 3); // $35,821
  });

  it('come with the price of a disk and of traffic, in the steps Microsoft counts', () => {
    expect(AZURE_PRICES.diskGibMonth).toBe(0.0803);
    expect(AZURE_PRICES.egressTiers).toEqual([
      { upToGiB: 100, perGiB: 0 },
      { upToGiB: 10_100, perGiB: 0.08 },
      { upToGiB: 50_100, perGiB: 0.065 },
      { upToGiB: 150_100, perGiB: 0.06 },
      { upToGiB: null, perGiB: 0.04 },
    ]);
    expect(AZURE_PRICES.defaultEgressTiers).toEqual([
      { upToGiB: 100, perGiB: 0 },
      { upToGiB: 10_335, perGiB: 0.087 },
      { upToGiB: 51_295, perGiB: 0.083 },
      { upToGiB: 153_695, perGiB: 0.07 },
      { upToGiB: null, perGiB: 0.05 },
    ]);
  });
});

describe("Google Cloud's prices", () => {
  it('include the discount Google gives by itself when a server runs all month', () => {
    expect(perMonth(GOOGLE_SERVER_ROWS, 'e2-standard-2')).toEqual({ vcpu: 2, memoryGiB: 8, monthly: 48.92, threeYear: 22.01 });
    // $0.097118 an hour would be $70.90; Google bills 20% less for a full month.
    expect(perMonth(GOOGLE_SERVER_ROWS, 'n2-standard-2')).toEqual({ vcpu: 2, memoryGiB: 8, monthly: 56.73, threeYear: 31.91 });
  });

  it('count the processors a shared server shows, not its share of one', () => {
    const vcpus = ['e2-micro', 'e2-small', 'e2-medium', 'f1-micro', 'g1-small'].map((id) => perMonth(GOOGLE_SERVER_ROWS, id).vcpu);
    expect(vcpus).toEqual([2, 2, 2, 1, 1]);
  });

  it('say so where Google lists no 3-year price', () => {
    expect(perMonth(GOOGLE_SERVER_ROWS, 't2a-standard-2').threeYear).toBeNull();
    expect(GOOGLE_PRICES.gpus.a100).toMatchObject({ instance: 'a2-ultragpu-1g', gpus: 1, threeYearMachineHourly: null });
  });

  it('take the H100 from the only machine Google sells for longer than a week', () => {
    expect(GOOGLE_PRICES.gpus.h100).toMatchObject({ instance: 'a3-highgpu-8g', gpus: 8 });
    expect(GOOGLE_PRICES.gpus.h100.machineHourly).toBeCloseTo(88.49, 2);
  });

  it('charge the default traffic price in steps', () => {
    expect(GOOGLE_PRICES.premiumEgressTiers).toEqual([
      { upToGiB: 1_024, perGiB: 0.12 },
      { upToGiB: 10_240, perGiB: 0.11 },
      { upToGiB: null, perGiB: 0.08 },
    ]);
  });
});
