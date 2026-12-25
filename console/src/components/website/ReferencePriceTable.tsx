import { CLOUDS, CLOUD_IDS, type ReferenceBaseline, formatUsd, referenceEstimates, savedRange } from '@lemnis/sdk';
import { DataTable } from '../shared/DataTable';

const COLUMNS = [
  { label: 'Workload' },
  ...CLOUD_IDS.map((id) => ({ label: CLOUDS[id].name, numeric: true })),
  { label: 'LEMNIS, estimated', numeric: true },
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
          ...CLOUD_IDS.map((id) => <CloudCell {...row.clouds[id]} />),
          <>
            <strong>{formatUsd(row.lemnisMonthlyUsd)}</strong>{' '}
            <span className="cell-note">
              saves <span>{savedRange(row)}</span>
            </span>
          </>,
        ],
      }))}
    />
  );
}

function CloudCell({ monthlyUsd, threeYearMonthlyUsd }: ReferenceBaseline) {
  const plan = threeYearMonthlyUsd === null ? '3-year price unknown' : `3-year plan ${formatUsd(threeYearMonthlyUsd)}`;
  return (
    <>
      {formatUsd(monthlyUsd)} <span className="cell-note">{plan}</span>
    </>
  );
}
