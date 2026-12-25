import {
  AKASH_PRICES_CHECKED_AT,
  CLOUDS,
  type CloudId,
  type ReferenceWorkloadId,
  andList,
  cheaperWithContract,
  referenceEstimates,
  savedRange,
  savesLessThanHalf,
} from '@lemnis/sdk';
import { formatDay } from '../runtime/format';

/**
 * Sentences about prices that the home page and the whitepaper share. They are
 * worked out from the estimator, so they stay true when a price list changes.
 */
const ROWS = referenceEstimates();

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

export const CHEAPER_WITH_CONTRACT = cheaperWithContract();
export const BELOW_PROMISE = savesLessThanHalf();
