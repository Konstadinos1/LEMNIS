/**
 * Where a customer should stay with their cloud, in the words the website and the
 * documents share. Worked out from the estimator, so a price refresh cannot leave
 * an old claim behind.
 */
import { TARGET_SAVINGS_RATIO } from '../pricing/catalog.js';
import { CLOUDS, CLOUD_IDS, type CloudId } from '../pricing/clouds.js';
import { andList, orList } from '../words.js';
import { type ReferenceEstimate, type ReferenceWorkloadId, referenceEstimates } from './reference.js';

const IN_A_SENTENCE: Readonly<Record<ReferenceWorkloadId, string>> = {
  'web-api': 'a small web API',
  'web-api-traffic': 'a web API with a lot of traffic',
  memory: 'a service with a lot of memory',
  h100: 'an H100',
  a100: 'an A100',
};

/** With a 3-year contract: "AWS is then cheaper for an H100 or an A100; Google Cloud for a small web API". */
export function cheaperWithContract(): string {
  const losses = perCloud(({ clouds, lemnisMonthlyUsd }, cloud) => {
    const { threeYearMonthlyUsd } = clouds[cloud];
    return threeYearMonthlyUsd !== null && threeYearMonthlyUsd < lemnisMonthlyUsd;
  });
  const cheaper = losses.map(({ cloud, rows }, index) => {
    const work = orList(rows.map(({ id }) => IN_A_SENTENCE[id]));
    return `${CLOUDS[cloud].name} ${index === 0 ? 'is then cheaper ' : ''}for ${work}`;
  });
  return [cheaper.join('; '), ...contractPricesMissing()].join('. ');
}

/** Saying nothing about a cloud would read as "never cheaper there". */
function contractPricesMissing(): string[] {
  const missing = CLOUD_IDS.filter((cloud) => referenceEstimates().every(({ clouds }) => clouds[cloud].threeYearMonthlyUsd === null));
  return missing.length === 0 ? [] : [`We have no 3-year prices for ${andList(missing.map((cloud) => CLOUDS[cloud].name))} yet`];
}

/** Where LEMNIS is cheaper but breaks its promise: "an A100 on AWS (44%) and an A100 on Azure (47%)". */
export function savesLessThanHalf(): string {
  const weak = perCloud(({ clouds }, cloud) => clouds[cloud].savedPercent < TARGET_SAVINGS_RATIO * 100);
  return andList(
    weak.flatMap(({ cloud, rows }) =>
      rows.map(({ id, clouds }) => `${IN_A_SENTENCE[id]} on ${CLOUDS[cloud].name} (${clouds[cloud].savedPercent}%)`),
    ),
  );
}

function perCloud(matches: (row: ReferenceEstimate, cloud: CloudId) => boolean) {
  const rows = referenceEstimates();
  return CLOUD_IDS.map((cloud) => ({ cloud, rows: rows.filter((row) => matches(row, cloud)) })).filter(
    (group) => group.rows.length > 0,
  );
}
