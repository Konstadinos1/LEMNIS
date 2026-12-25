import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AKASH_PRICES_CHECKED_AT,
  CLOUDS,
  FILE_STORAGE_COMPARISON,
  fargateEstimate,
  formatUsd,
  referenceEstimates,
} from '../index.js';

const REPO_ROOT = new URL('../../../../', import.meta.url);
const read = (file: string): string => readFileSync(fileURLToPath(new URL(file, REPO_ROOT)), 'utf8');

const rows = [
  ...referenceEstimates().filter(({ id }) => id !== 'memory').map(({ clouds, ...row }) => ({ ...row, ...clouds.aws })),
  fargateEstimate(),
];
const tableRow = (row: (typeof rows)[number]): string =>
  `| ${row.label} (${row.size}) | ${formatUsd(row.monthlyUsd)} | ${formatUsd(row.threeYearMonthlyUsd!)} | ` +
  `${formatUsd(row.lemnisMonthlyUsd)} | ${row.savedPercent}% |`;

/** After a price refresh, copy the rows this prints into the documents. */
describe.each(['README.md', 'docs/PRICING.md', 'docs/ARCHITECTURE.md'])('%s', (file) => {
  const text = read(file);

  it.each(rows.map((row) => [row.label, tableRow(row)]))("shows the estimator's numbers for %s", (_label, row) => {
    expect(text.includes(row), `${file} should contain this row:\n${row}`).toBe(true);
  });

  it('dates the prices and says what storing files on the Internet Computer costs', () => {
    expect(text).toContain(CLOUDS.aws.pricesPublished);
    expect(text).toContain(AKASH_PRICES_CHECKED_AT);
    expect(text).toContain(formatUsd(FILE_STORAGE_COMPARISON.s3MonthlyUsd));
    expect(text).toContain(formatUsd(FILE_STORAGE_COMPARISON.icpMonthlyUsd));
  });
});

it.each(['docs/PRICING.md', 'docs/ARCHITECTURE.md'])('%s says how much cheaper an H100 is on AWS for three years', (file) => {
  const h100 = referenceEstimates().find((row) => row.id === 'h100')!;
  // Rounded against LEMNIS, like the note the estimator shows.
  const percent = Math.ceil((1 - h100.clouds.aws.threeYearMonthlyUsd! / h100.lemnisMonthlyUsd) * 100);
  expect(read(file)).toContain(`about ${percent}% less`);
});
