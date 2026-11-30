import type { ProjectSavingsEstimate } from '@lemnis/sdk';

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pad(text: string, width: number, right = false): string {
  const gap = ' '.repeat(Math.max(0, width - text.length));
  return right ? `${gap}${text}` : `${text}${gap}`;
}

const MIN_WIDTHS = [14, 28, 12, 13, 8] as const;
const RIGHT_ALIGNED = [false, false, true, true, true] as const;

export function formatEstimateTable(est: ProjectSavingsEstimate): string {
  const header = ['SERVICE', 'AWS BASELINE', 'AWS $/mo', 'LEMNIS $/mo', 'SAVED'];
  const body: string[][] = est.services.map((svc) => [
    svc.service,
    svc.awsBaselineLabel,
    formatUsd(svc.awsMonthlyUsd),
    `${formatUsd(svc.lemnisMonthlyUsd)}${svc.confidence === 'estimate' ? '*' : ''}`,
    `${svc.savedPercent}%`,
  ]);
  if (est.internetEgressGiB > 0) {
    body.push(['egress', `${est.internetEgressGiB} GiB internet`, formatUsd(est.awsEgressMonthlyUsd), formatUsd(0), '100%']);
  }
  if (est.fromAwsGiB > 0) {
    body.push(['from_aws', `${est.fromAwsGiB} GiB still paid to AWS`, formatUsd(0), formatUsd(est.fromAwsStillPaidToAwsUsd), '—']);
  }
  const total = [
    'TOTAL',
    est.region ? `region: ${est.region}` : 'region: global',
    formatUsd(est.totalAwsMonthlyUsd),
    formatUsd(est.totalLemnisMonthlyUsd),
    `${est.totalSavedPercent}%`,
  ];

  // Size each column to its widest cell so long baseline labels are never cut off.
  const widths = MIN_WIDTHS.map((min, col) =>
    Math.max(min, ...[header, ...body, total].map((row) => row[col].length)),
  );
  const renderRow = (row: string[]): string =>
    row.map((cell, col) => pad(cell, widths[col], RIGHT_ALIGNED[col])).join(' ');
  const rule = '─'.repeat(widths.reduce((sum, w) => sum + w, 0) + widths.length - 1);

  const lines: string[] = [
    `LEMNIS estimate vs AWS on-demand (us-east-1) · checked ${est.pricesCheckedAt} · markup ${est.markupPercent}%`,
    '',
    renderRow(header),
    rule,
    ...body.map(renderRow),
    rule,
    renderRow(total),
  ];

  if (est.notes.length > 0) {
    lines.push('');
    for (const note of est.notes) {
      lines.push(`  ℹ ${note}`);
    }
  }

  return lines.join('\n');
}
