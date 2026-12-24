import { type ProjectSavingsEstimate, formatUsd } from '@lemnis/sdk';
import { DataTable, type TableRow } from '../shared/DataTable';

const COLUMNS = [
  { label: 'Service' },
  { label: 'On AWS today' },
  { label: 'AWS / month', numeric: true },
  { label: 'LEMNIS / month', numeric: true },
  { label: 'Saved', numeric: true },
  { label: 'Price limit', numeric: true },
];

export function EstimateTable({ estimate }: { estimate: ProjectSavingsEstimate }) {
  const rows: TableRow[] = estimate.services.map((line) => ({
    key: line.service,
    cells: [
      <>
        <strong>{line.service}</strong> <span className="cell-note">{line.specSummary}</span>
      </>,
      line.awsBaselineLabel,
      formatUsd(line.awsMonthlyUsd),
      formatUsd(line.lemnisMonthlyUsd),
      `${line.savedPercent}%`,
      formatUsd(line.bidCapMonthlyUsd),
    ],
  }));
  return <DataTable caption="Estimate by service" columns={COLUMNS} rows={[...rows, ...trafficRows(estimate), totalRow(estimate)]} />;
}

function trafficRows(estimate: ProjectSavingsEstimate): TableRow[] {
  const rows: TableRow[] = [];
  if (estimate.internetEgressGiB > 0) {
    const aws = formatUsd(estimate.awsEgressMonthlyUsd);
    rows.push({
      key: 'traffic to the internet',
      cells: ['Traffic to the internet', gib(estimate.internetEgressGiB), aws, 'included', null, null],
    });
  }
  if (estimate.fromAwsGiB > 0) {
    const stillPaid = formatUsd(estimate.fromAwsStillPaidToAwsUsd);
    rows.push({
      key: 'data read from AWS',
      cells: ['Data read from AWS, still paid to AWS', gib(estimate.fromAwsGiB), 'included', stillPaid, null, null],
    });
  }
  return rows;
}

function totalRow(estimate: ProjectSavingsEstimate): TableRow {
  return {
    key: 'total of all rows',
    isTotal: true,
    cells: [
      'Total',
      null,
      formatUsd(estimate.totalAwsMonthlyUsd),
      formatUsd(estimate.totalLemnisMonthlyUsd),
      `${estimate.totalSavedPercent}%`,
      null,
    ],
  };
}

function gib(amount: number): string {
  return `${amount.toLocaleString('en-US')} GiB`;
}
