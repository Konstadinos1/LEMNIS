import {
  AKASH_PRICES_CHECKED_AT,
  CLOUDS,
  CLOUD_IDS,
  type CloudId,
  type ReferenceEstimate,
  type ReferenceWorkloadId,
  TARGET_SAVINGS_RATIO,
  andList,
  orList,
  referenceEstimates,
  savedRange,
} from '@lemnis/sdk';
import { formatDay } from '../runtime/format';

/**
 * Sentences about prices that the home page and the whitepaper share. They are
 * worked out from the estimator, so they stay true when a price list changes.
 */
const ROWS = referenceEstimates();

const IN_A_SENTENCE: Record<ReferenceWorkloadId, string> = {
  'web-api': 'a small web API',
  'web-api-traffic': 'a web API with a lot of traffic',
  memory: 'a service with a lot of memory',
  h100: 'an H100',
  a100: 'an A100',
};

/** Against all three clouds: "52% to 62%". */
export const savedOn = (id: ReferenceWorkloadId): string => {
  const row = ROWS.find((candidate) => candidate.id === id);
  return row ? savedRange(row) : '';
};

export const savedAgainst = (cloud: CloudId, id: ReferenceWorkloadId): string =>
  `${ROWS.find((row) => row.id === id)?.clouds[cloud].savedPercent}%`;

export const AKASH_CHECKED = formatDay(AKASH_PRICES_CHECKED_AT);

/** "AWS in us-east-1 (Dec 24, 2026), Azure in East US (...) and Google Cloud in us-central1 (...)" */
export const PRICE_LISTS = andList(
  Object.values(CLOUDS).map(({ name, region, pricesPublished }) => `${name} in ${region} (${formatDay(pricesPublished)})`),
);

/** Where a 3-year contract beats LEMNIS: "AWS is then cheaper for an H100 or an A100; Google Cloud for a small web API." */
export const CHEAPER_WITH_CONTRACT = perCloud((row, cloud) => {
  const { threeYearMonthlyUsd } = row.clouds[cloud];
  return threeYearMonthlyUsd !== null && threeYearMonthlyUsd < row.lemnisMonthlyUsd;
})
  .map(({ cloud, rows }, index) => {
    const work = orList(rows.map(({ id }) => IN_A_SENTENCE[id]));
    return `${CLOUDS[cloud].name} ${index === 0 ? 'is then cheaper ' : ''}for ${work}`;
  })
  .join('; ');

/** Where LEMNIS is cheaper but breaks its promise: "an A100 on AWS (44%) and an A100 on Azure (47%)". */
export const BELOW_PROMISE = andList(
  perCloud((row, cloud) => row.clouds[cloud].savedPercent < TARGET_SAVINGS_RATIO * 100).flatMap(({ cloud, rows }) =>
    rows.map(({ id, clouds }) => `${IN_A_SENTENCE[id]} on ${CLOUDS[cloud].name} (${clouds[cloud].savedPercent}%)`),
  ),
);

function perCloud(matches: (row: ReferenceEstimate, cloud: CloudId) => boolean) {
  return CLOUD_IDS.map((cloud) => ({ cloud, rows: ROWS.filter((row) => matches(row, cloud)) })).filter(({ rows }) => rows.length > 0);
}
