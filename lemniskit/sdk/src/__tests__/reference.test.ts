import { describe, expect, it } from 'vitest';
import {
  CLOUD_IDS,
  FILE_STORAGE_COMPARISON,
  cheaperWithContract,
  fargateEstimate,
  referenceEstimates,
  savedRange,
  savesLessThanHalf,
} from '../index.js';

describe('the workloads in every published price table', () => {
  const rows = referenceEstimates();

  it('compare what LEMNIS is for with each cloud, including where it does not win', () => {
    expect(rows.map(({ id, clouds: { aws, azure, google }, lemnisMonthlyUsd }) => [
      id, aws.monthlyUsd, azure.monthlyUsd, google.monthlyUsd, lemnisMonthlyUsd,
    ])).toEqual([
      ['web-api', 64.38, 64.39, 50.52, 24],
      ['web-api-traffic', 100.38, 96.39, 76.02, 24],
      ['memory', 84.09, 84.1, 67.59, 39.36],
      ['h100', 5030.4, 5103.43, 8082.71, 2488.44],
      ['a100', 2512.54, 2689.32, 3708.22, 1402.2],
    ]);
  });

  it('say what each saves, rounded down', () => {
    expect(rows.map(({ id, clouds }) => [id, ...CLOUD_IDS.map((cloud) => clouds[cloud].savedPercent)])).toEqual([
      ['web-api', 62, 62, 52],
      ['web-api-traffic', 76, 75, 68],
      ['memory', 53, 53, 41],
      ['h100', 50, 51, 69],
      ['a100', 44, 47, 62],
    ]);
  });

  it('say in words where the cloud is the better choice', () => {
    expect(cheaperWithContract()).toBe(
      'AWS is then cheaper for a service with a lot of memory, an H100 or an A100; ' +
        'Azure for a service with a lot of memory or an A100; ' +
        'Google Cloud for a small web API or a service with a lot of memory',
    );
    expect(savesLessThanHalf()).toBe(
      'an A100 on AWS (44%), an A100 on Azure (47%) and a service with a lot of memory on Google Cloud (41%)',
    );
  });

  it('show the 3-year price where the price list has one', () => {
    expect(rows.map(({ id, clouds }) => [id, ...CLOUD_IDS.map((cloud) => clouds[cloud].threeYearMonthlyUsd)])).toEqual([
      ['web-api', 28.61, 26.41, 23.61],
      ['web-api-traffic', 64.61, 58.41, 49.11],
      ['memory', 37.37, 32.94, 31.3],
      ['h100', 2177.68, 2810.5, 3554.37],
      ['a100', 1077.25, 1003.06, null],
    ]);
  });

  it('back the headline: half the bill on web servers and H100 GPUs, at every cloud', () => {
    for (const { id, clouds } of rows.filter((row) => ['web-api', 'web-api-traffic', 'h100'].includes(row.id))) {
      for (const cloud of CLOUD_IDS) expect(clouds[cloud].savedPercent, `${id} at ${cloud}`).toBeGreaterThanOrEqual(50);
    }
  });

  it('sum up the saving across the clouds', () => {
    const [webApi] = rows;
    expect(rows.map(savedRange)).toEqual(['52% to 62%', '68% to 76%', '41% to 53%', '50% to 69%', '44% to 62%']);
    const { aws } = webApi.clouds;
    expect(savedRange({ ...webApi, clouds: { aws, azure: aws, google: aws } }), 'no range when all agree').toBe('62%');
  });
});

it('a worker on AWS Fargate is compared with Fargate itself', () => {
  expect(fargateEstimate()).toMatchObject({ monthlyUsd: 72.08, threeYearMonthlyUsd: 39.64, lemnisMonthlyUsd: 16.32, savedPercent: 77 });
});

it('files are far cheaper on S3 than in a canister', () => {
  const { gib, s3MonthlyUsd, icpMonthlyUsd } = FILE_STORAGE_COMPARISON;
  expect([gib, s3MonthlyUsd]).toEqual([100, 2.3]);
  expect(icpMonthlyUsd / s3MonthlyUsd).toBeGreaterThan(45);
});
