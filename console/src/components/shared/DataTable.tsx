import type { ReactNode } from 'react';

export interface TableColumn {
  label: string;
  numeric?: boolean;
}

export interface TableRow {
  key: string;
  /** `null` shows a dash, and nothing at all on phones. */
  cells: readonly ReactNode[];
  isTotal?: boolean;
}

interface DataTableProps {
  caption: string;
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
  whenEmpty?: string;
}

/**
 * On phones the stylesheet turns each row into a card. Changing `display` makes
 * browsers forget it is a table, so the roles say it again for screen readers.
 */
export function DataTable({ caption, columns, rows, whenEmpty }: DataTableProps) {
  if (rows.length === 0) return <p className="empty-note">{whenEmpty}</p>;
  return (
    <div className="table-wrap">
      <table role="table" aria-label={caption} className="data-table">
        <thead role="rowgroup">
          <tr role="row">
            {columns.map(({ label, numeric }) => (
              <th key={label} role="columnheader" scope="col" className={numeric ? 'num' : undefined}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map(({ key, cells, isTotal }) => (
            <tr key={key} role="row" className={isTotal ? 'total-row' : undefined}>
              <th role="rowheader" scope="row">
                {cells[0]}
              </th>
              {cells.slice(1).map((cell, index) => (
                <DataCell key={columns[index + 1].label} column={columns[index + 1]} cell={cell} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DataCell({ column: { label, numeric }, cell }: { column: TableColumn; cell: ReactNode }) {
  const classes = [numeric && 'num', cell === null && 'is-empty'].filter(Boolean).join(' ');
  return (
    <td role="cell" data-label={label} className={classes || undefined}>
      {cell ?? '–'}
    </td>
  );
}
