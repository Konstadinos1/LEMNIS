import { CLOUDS, type CloudId, type ProjectSavingsEstimate, formatUsd } from '@lemnis/sdk';
import { DataTable, type TableRow } from '../shared/DataTable';

export function EstimateTable({ estimate }: { estimate: ProjectSavingsEstimate }) {
  const { clouds, services } = estimate;
  const only = clouds.length === 1 ? CLOUDS[clouds[0].cloud].name : null;
  // With one cloud the column says which one it is, so the rows do not have to.
  const at = (cloud: CloudId, text: string): string => (only ? text : `${CLOUDS[cloud].name}: ${text}`);
  const columns = [
    { label: 'Service' },
    { label: only ? `On ${only} today` : 'Where it runs today' },
    { label: `${only ?? 'Cloud'} / month`, numeric: true },
    { label: 'LEMNIS / month', numeric: true },
    { label: 'Saved', numeric: true },
    { label: 'Price limit', numeric: true },
  ];
  const rows: TableRow[] = services.map((line) => ({
    key: line.service,
    cells: [
      <>
        <strong>{line.service}</strong> <span className="cell-note">{line.specSummary}</span>
      </>,
      at(line.cloud, line.baselineLabel),
      formatUsd(line.cloudMonthlyUsd),
      formatUsd(line.lemnisMonthlyUsd),
      `${line.savedPercent}%`,
      formatUsd(line.bidCapMonthlyUsd),
    ],
  }));
  return <DataTable caption="Estimate by service" columns={columns} rows={[...rows, ...trafficRows(estimate, at), totalRow(estimate)]} />;
}

function trafficRows({ clouds }: ProjectSavingsEstimate, at: (cloud: CloudId, text: string) => string): TableRow[] {
  const toInternet = clouds
    .filter(({ egressGiB }) => egressGiB > 0)
    .map(({ cloud, egressGiB, egressMonthlyUsd }) => ({
      key: `traffic to the internet, ${cloud}`,
      cells: ['Traffic to the internet', at(cloud, gib(egressGiB)), formatUsd(egressMonthlyUsd), 'included', null, null],
    }));
  const readBack = clouds
    .filter(({ readBackGiB }) => readBackGiB > 0)
    .map(({ cloud, readBackGiB, readBackMonthlyUsd }) => {
      const { name } = CLOUDS[cloud];
      const label = `Data read from ${name}, still paid to ${name}`;
      return { key: `data read, ${cloud}`, cells: [label, gib(readBackGiB), 'included', formatUsd(readBackMonthlyUsd), null, null] };
    });
  return [...toInternet, ...readBack];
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
