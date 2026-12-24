import { useState } from 'react';
import { countOf } from '../../runtime/format';
import { type DbTableRecord, opCreateTable, opDeleteRecord, opInsertRecord } from '../../runtime/protocol28Store';
import { DataTable } from '../shared/DataTable';
import type { SectionProps } from './section';

const COLUMNS = [{ label: 'Record' }, { label: 'Fields' }, { label: 'Action', numeric: true }];

export function DatabaseSection(props: SectionProps) {
  const { state, persona } = props;
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const tables = Object.values(state.tables).filter((table) => table.owner === persona.principal);
  const selected = tables.find((table) => table.name === selectedName) ?? tables[0];

  return (
    <div className="grid-2 align-start">
      <section className="sheet sheet-pad stack-md" aria-labelledby="tables-title">
        <h2 id="tables-title" className="panel-title">
          Tables
        </h2>
        <CreateTableForm {...props} onCreated={setSelectedName} />
        {tables.length === 0 && <p className="empty-note">You have no tables yet.</p>}
        <ul className="choice-list">
          {tables.map((table) => (
            <li key={table.name}>
              <button
                type="button"
                className="choice"
                aria-pressed={table === selected}
                onClick={() => setSelectedName(table.name)}
              >
                <strong>{table.name}</strong>
                <span className="cell-note">{countOf(table.recordCount, 'record')}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {selected && <TablePanel key={selected.name} {...props} table={selected} />}
    </div>
  );
}

function CreateTableForm({ state, persona, run, onCreated }: SectionProps & { onCreated: (name: string) => void }) {
  const [name, setName] = useState('');
  function create(event: React.FormEvent) {
    event.preventDefault();
    const tableName = name.trim();
    if (run(opCreateTable(state, persona, tableName), () => `${tableName} is ready.`)) {
      onCreated(tableName);
      setName('');
    }
  }
  return (
    <form onSubmit={create} className="inline-form">
      <label className="field">
        <span className="field-label">New table</span>
        <input className="input mono" placeholder="customers" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" className="btn btn-primary">
        Create table
      </button>
    </form>
  );
}

type TableProps = SectionProps & { table: DbTableRecord };

function TablePanel(props: TableProps) {
  const { state, persona, run, table } = props;
  const [search, setSearch] = useState('');
  const wanted = search.trim();
  const records = Object.values(table.records).filter(
    ({ data }) => wanted === '' || data.some(([, content]) => content === wanted),
  );
  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="records-title">
      <h2 id="records-title" className="panel-title">
        Records in {table.name}
      </h2>
      <AddRecordForm {...props} />
      <label className="field">
        <span className="field-label">Show only records with this exact value</span>
        <input type="search" className="input mono" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <DataTable
        caption={`Records in ${table.name}`}
        columns={COLUMNS}
        rows={records.map(({ id, data }) => ({
          key: id,
          cells: [
            <strong>{id}</strong>,
            <code>{data.map(([field, value]) => `${field}: ${value}`).join(', ')}</code>,
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => run(opDeleteRecord(state, persona, table.name, id), () => `${id} is deleted.`)}
            >
              Delete <span className="visually-hidden">{id}</span>
            </button>,
          ],
        }))}
        whenEmpty={wanted === '' ? 'No records yet.' : 'No record has this value.'}
      />
    </section>
  );
}

function AddRecordForm({ state, persona, run, table }: TableProps) {
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  function add(event: React.FormEvent) {
    event.preventDefault();
    const data: Array<[string, string]> = [[field.trim(), value.trim()]];
    if (run(opInsertRecord(state, persona, table.name, data), ({ record }) => `${record.id} is saved.`)) {
      setField('');
      setValue('');
    }
  }
  return (
    <form onSubmit={add} className="inline-form">
      <label className="field">
        <span className="field-label">Field</span>
        <input className="input mono" placeholder="flag" value={field} onChange={(event) => setField(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Value</span>
        <input className="input mono" placeholder="beta" value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button type="submit" className="btn btn-primary">
        Add record
      </button>
    </form>
  );
}
