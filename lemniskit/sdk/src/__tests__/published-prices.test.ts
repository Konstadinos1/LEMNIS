import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AKASH_PRICES_CHECKED_AT,
  CLOUDS,
  CLOUD_IDS,
  DEFAULT_MARKUP_PERCENT,
  FILE_STORAGE_COMPARISON,
  cheaperWithContract,
  estimateProjectSavings,
  fargateEstimate,
  formatUsd,
  parseLemnisYaml,
  referenceEstimates,
  savedRange,
  savesLessThanHalf,
  withArticle,
} from '../index.js';

const REPO_ROOT = new URL('../../../../', import.meta.url);
const read = (file: string): string => readFileSync(fileURLToPath(new URL(file, REPO_ROOT)), 'utf8');
/** Line breaks and Markdown's bold are not part of a sentence. */
const sentencesOf = (text: string): string => text.replaceAll('**', '').replace(/\s+/g, ' ');

const rows = referenceEstimates();
const priceRow = (row: (typeof rows)[number]): string =>
  `| ${row.label} (${row.size}) | ${CLOUD_IDS.map((id) => formatUsd(row.clouds[id].monthlyUsd)).join(' | ')} | ` +
  `${formatUsd(row.lemnisMonthlyUsd)} | ${savedRange(row)} |`;
const contractRow = (row: (typeof rows)[number]): string => {
  const prices = CLOUD_IDS.map((id) => row.clouds[id].threeYearMonthlyUsd);
  return `| ${row.label} | ${prices.map((usd) => (usd === null ? 'unknown' : formatUsd(usd))).join(' | ')} | ${formatUsd(row.lemnisMonthlyUsd)} |`;
};

/** After a price refresh, copy what this prints into the documents. */
describe.each(['README.md', 'docs/PRICING.md', 'docs/ARCHITECTURE.md'])('%s', (file) => {
  const text = read(file);
  const contains = (part: string) => expect(sentencesOf(text).includes(part), `${file} should contain:\n${part}`).toBe(true);

  it.each(rows.map((row) => [row.label, priceRow(row)]))("shows the estimator's numbers for %s", (_label, row) => {
    expect(text.includes(row), `${file} should contain this row:\n${row}`).toBe(true);
  });

  it.each(CLOUD_IDS)('says where and when the %s prices were published', (id) => {
    contains(`${CLOUDS[id].region}, ${CLOUDS[id].pricesPublished}`);
  });

  it('says when a customer should stay where they are', () => {
    contains(cheaperWithContract());
    contains(savesLessThanHalf());
    contains(formatUsd(FILE_STORAGE_COMPARISON.s3MonthlyUsd));
    contains(formatUsd(FILE_STORAGE_COMPARISON.icpMonthlyUsd));
  });

  it('dates the Akash prices, and quotes no saving that the estimator does not give', () => {
    contains(`Akash prices checked ${AKASH_PRICES_CHECKED_AT}`);
    const known = rows.map(savedRange);
    expect((text.match(/\d+% to \d+%/g) ?? []).filter((range) => !known.includes(range))).toEqual([]);
  });
});

describe('docs/PRICING.md', () => {
  const text = read('docs/PRICING.md');
  const webApi = (service: object) =>
    estimateProjectSavings(
      parseLemnisYaml(JSON.stringify({ project: 'shop', services: { api: { image: 'api:1', storage: '20Gi', ...service } } })).manifest,
    ).services[0];

  it.each(rows.map((row) => [row.label, contractRow(row)]))('compares a 3-year contract for %s', (_label, row) => {
    expect(text.includes(row), `docs/PRICING.md should contain this row:\n${row}`).toBe(true);
  });

  it('says what a worker on AWS Fargate costs', () => {
    const { monthlyUsd, lemnisMonthlyUsd, savedPercent } = fargateEstimate();
    expect(text).toContain(`${formatUsd(monthlyUsd)} a month there and about ${formatUsd(lemnisMonthlyUsd)} with LEMNIS, ${savedPercent}% less`);
  });

  it('works out the price limit like the estimator', () => {
    const api = webApi({ cpu: 2, memory: '8Gi', today: { aws: 'm7i.large' } });
    const limit = api.bidCapMonthlyUsd;
    const highestBid = Math.floor((limit * 100) / (1 + DEFAULT_MARKUP_PERCENT / 100)) / 100;
    expect(text).toContain(`AWS charges ${formatUsd(api.cloudMonthlyUsd)}, so your limit is ${formatUsd(limit)}`);
    expect(text).toContain(`a provider may bid up to ${formatUsd(highestBid)}`);
    expect(text).toContain(`We expect about ${formatUsd(api.akashBaseMonthlyUsd)}, which makes ${formatUsd(api.lemnisMonthlyUsd)} for you`);
  });

  it('names a very small server on each cloud that LEMNIS cannot beat', () => {
    const smallest = [
      { cloud: 'aws', server: 't3.micro' },
      { cloud: 'azure', server: 'B2ats_v2' },
      { cloud: 'google', server: 'e2-micro' },
    ] as const;
    for (const { cloud, server } of smallest) {
      const estimate = webApi({ cpu: 2, memory: '1Gi', today: { [cloud]: server } });
      expect(estimate.savedMonthlyUsd).toBeLessThan(0);
      const name = `${withArticle(CLOUDS[cloud].name)} \`${server}\``;
      expect(text).toMatch(new RegExp(`\\${formatUsd(estimate.cloudMonthlyUsd)} (?:a month )?for ${name}`));
      expect(text).toContain(`LEMNIS would cost ${formatUsd(estimate.lemnisMonthlyUsd)}`);
    }
  });
});
