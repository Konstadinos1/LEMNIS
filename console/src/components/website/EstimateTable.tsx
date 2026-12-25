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
      line.baselineLabel,
      formatUsd(line.cloudMonthlyUsd),
      formatUsd(line.lemnisMonthlyUsd),
      `${line.savedPercent}%`,
      formatUsd(line.bidCapMonthlyUsd),
    ],
  }));
  return <DataTable caption="Estimate by service" columns={COLUMNS} rows={[...rows, ...trafficRows(estimate), totalRow(estimate)]} />;
}

function trafficRows(estimate: ProjectSavingsEstimate): TableRow[] {
  const rows: TableRow[] = [];
  const [traffic] = estimate.clouds;
  if (traffic.egressGiB > 0) {
    const aws = formatUsd(traffic.egressMonthlyUsd);
    rows.push({
      key: 'traffic to the internet',
      cells: ['Traffic to the internet', gib(traffic.egressGiB), aws, 'included', null, null],
    });
  }
  if (traffic.readBackGiB > 0) {
    const stillPaid = formatUsd(traffic.readBackMonthlyUsd);
    rows.push({
      key: 'data read from AWS',
      cells: ['Data read from AWS, still paid to AWS', gib(traffic.readBackGiB), 'included', stillPaid, null, null],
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
      formatUsd(estimate.totalCloudMonthlyUsd),
      formatUsd(estimate.totalLemnisMonthlyUsd),
      `${estimate.totalSavedPercent}%`,
      null,
    ],
  };
}

function gib(amount: number): string {
  return `${amount.toLocaleString('en-US')} GiB`;
}
