import {
  CLOUDS,
  type CloudId,
  type ProjectSavingsEstimate,
  andList,
  cloudNames,
  formatUsd,
  listPriceName,
} from '@lemnis/sdk';

const NO_SAVING = '—';

function pad(text: string, width: number, right = false): string {
  const gap = ' '.repeat(Math.max(0, width - text.length));
  return right ? `${gap}${text}` : `${text}${gap}`;
}

const MIN_WIDTHS = [14, 28, 12, 13, 8] as const;
const RIGHT_ALIGNED = [false, false, true, true, true] as const;

/** "Azure, pay as you go": what a LEMNIS price is compared with. */
export function comparedWith(est: ProjectSavingsEstimate): string {
  const ids = est.clouds.map(({ cloud }) => cloud);
  return `${cloudNames(ids)}, ${listPriceName(ids)}`;
}

export function formatEstimateTable(est: ProjectSavingsEstimate): string {
  const clouds = est.clouds.map(({ cloud }) => CLOUDS[cloud]);
  const column = clouds.length === 1 ? clouds[0].name.toUpperCase() : 'CLOUD';
  const rows = {
    header: ['SERVICE', `${column} BASELINE`, `${column} $/mo`, 'LEMNIS $/mo', 'SAVED'],
    body: bodyRows(est),
    total: [
      'TOTAL',
      est.region ? `region: ${est.region}` : 'region: global',
      formatUsd(est.totalCloudMonthlyUsd),
      formatUsd(est.totalLemnisMonthlyUsd),
      `${est.totalSavedPercent}%`,
    ],
  };
  const published = est.clouds.map(({ cloud, pricesPublished }) => `${CLOUDS[cloud].name} prices published ${pricesPublished}`);
  return [
    `LEMNIS estimate vs ${comparedWith(est)} (${andList(clouds.map(({ region }) => region))}) · markup ${est.markupPercent}%`,
    [...published, `Akash prices checked ${est.akashPricesCheckedAt}`].join(' · '),
    '',
    ...aligned(rows),
    ...(est.notes.length > 0 ? [''] : []),
    ...est.notes.map((note) => `  ℹ ${note}`),
  ].join('\n');
}

function bodyRows(est: ProjectSavingsEstimate): string[][] {
  // With one cloud the column header already says which one it is.
  const at = (cloud: CloudId, text: string): string => (est.clouds.length === 1 ? text : `${CLOUDS[cloud].name}: ${text}`);
  const body = est.services.map((svc) => [
    svc.service,
    at(svc.cloud, svc.baselineLabel),
    formatUsd(svc.cloudMonthlyUsd),
    formatUsd(svc.lemnisMonthlyUsd),
    `${svc.savedPercent}%`,
  ]);
  for (const { cloud, egressGiB, egressMonthlyUsd } of est.clouds) {
    if (egressGiB === 0) continue;
    const saved = egressMonthlyUsd > 0 ? '100%' : NO_SAVING;
    body.push(['egress', at(cloud, `${egressGiB} GiB internet`), formatUsd(egressMonthlyUsd), formatUsd(0), saved]);
  }
  for (const { cloud, readBackGiB, readBackMonthlyUsd } of est.clouds) {
    if (readBackGiB === 0) continue;
    const label = `${readBackGiB} GiB still paid to ${CLOUDS[cloud].name}`;
    body.push([`from_${cloud}`, label, formatUsd(0), formatUsd(readBackMonthlyUsd), NO_SAVING]);
  }
  return body;
}

/** Size each column to its widest cell, so long labels are never cut off. */
function aligned({ header, body, total }: { header: string[]; body: string[][]; total: string[] }): string[] {
  const widths = MIN_WIDTHS.map((min, col) => Math.max(min, ...[header, ...body, total].map((row) => row[col].length)));
  const renderRow = (row: string[]): string =>
    row.map((cell, col) => pad(cell, widths[col], RIGHT_ALIGNED[col])).join(' ');
  const rule = '─'.repeat(widths.reduce((sum, w) => sum + w, 0) + widths.length - 1);
  return [renderRow(header), rule, ...body.map(renderRow), rule, renderRow(total)];
}
