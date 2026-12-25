import { describe, expect, it } from 'vitest';
import { GOOGLE_PRICES, GOOGLE_PRICES_PUBLISHED, GOOGLE_SERVER_ROWS } from '../pricing/google-prices.generated.js';

const HOURS = 730;
const MAX_VCPU = 64;

type Row = readonly [id: string, vcpu: number, memoryGiB: number, hourlyUsd: number, threeYearHourlyUsd: number | null];

function perMonth(rows: readonly Row[], name: string) {
  const [, vcpu, memoryGiB, hourly, threeYear] = rows.find(([id]) => id === name)!;
  const month = (usd: number | null) => usd && Number((usd * HOURS).toFixed(2));
  return { vcpu, memoryGiB, monthly: month(hourly), threeYear: month(threeYear) };
}

describe("Google Cloud's prices", () => {
  it('cover the ordinary servers up to 64 vCPU, each once and with a believable price', () => {
    expect(GOOGLE_PRICES_PUBLISHED).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(GOOGLE_SERVER_ROWS.length).toBeGreaterThan(150);
    expect(new Set(GOOGLE_SERVER_ROWS.map(([id]) => id)).size).toBe(GOOGLE_SERVER_ROWS.length);
    for (const [id, vcpu, memoryGiB, hourly, threeYear] of GOOGLE_SERVER_ROWS) {
      expect(id).not.toMatch(/lssd|metal|custom|^(?:a\d|g[2-9])/);
      expect(vcpu, id).toBeLessThanOrEqual(MAX_VCPU);
      expect(memoryGiB, id).toBeGreaterThan(0);
      expect(hourly, id).toBeGreaterThan(0);
      if (threeYear !== null) expect(threeYear, id).toBeLessThan(hourly);
    }
  });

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
