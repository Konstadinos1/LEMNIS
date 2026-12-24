import { describe, expect, it } from 'vitest';
import { FILE_STORAGE_COMPARISON, referenceEstimates } from '../index.js';

describe('the workloads in every published price table', () => {
  it('compare the workloads LEMNIS is for, including the one it does not win', () => {
    const rows = referenceEstimates().map((r) => [r.id, r.awsMonthlyUsd, r.awsThreeYearMonthlyUsd, r.lemnisMonthlyUsd, r.savedPercent]);
    expect(rows).toEqual([
      ['web-api', 64.38, 28.61, 24, 62],
      ['web-api-traffic', 100.38, 64.61, 24, 76],
      ['fargate-worker', 72.08, 39.64, 16.32, 77],
      ['h100', 5030.4, 2177.68, 2488.44, 50],
      ['a100', 2512.54, 1077.25, 1402.2, 44],
    ]);
  });

  it('say that files are far cheaper on S3 than in a canister', () => {
    const { gib, s3MonthlyUsd, icpMonthlyUsd } = FILE_STORAGE_COMPARISON;
    expect([gib, s3MonthlyUsd]).toEqual([100, 2.3]);
    expect(icpMonthlyUsd / s3MonthlyUsd).toBeGreaterThan(45);
  });
});
