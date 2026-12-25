import { formatUsd, referenceEstimates } from '@lemnis/sdk';
import { DataTable } from '../shared/DataTable';

const COLUMNS = [
  { label: 'Workload' },
  { label: 'AWS on demand', numeric: true },
  { label: 'AWS 3-year plan', numeric: true },
  { label: 'LEMNIS estimate', numeric: true },
  { label: 'Saved vs on demand', numeric: true },
];

/** Computed on the page, so it always says what the estimator says. */
export function ReferencePriceTable({ caption }: { caption: string }) {
  return (
    <DataTable
      caption={caption}
      columns={COLUMNS}
      rows={referenceEstimates().map((row) => ({
        key: row.id,
        cells: [
          <>
            {row.label} <span className="cell-note">{row.size}</span>
          </>,
          formatUsd(row.clouds.aws.monthlyUsd),
          formatUsd(row.clouds.aws.threeYearMonthlyUsd ?? 0),
          <strong>{formatUsd(row.lemnisMonthlyUsd)}</strong>,
          `${row.clouds.aws.savedPercent}%`,
        ],
      }))}
    />
  );
}
