import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { type CanisterSpec, PROTOCOL_28_CANISTERS } from '../../data/canisters';
import { DataTable } from '../shared/DataTable';

const STEPS = [
  {
    title: 'You describe your services',
    text: 'One lemnis.yaml file lists your images, processor, memory and price limit. The estimator shows the saving.',
    isBuilt: true,
    state: 'Works today',
  },
  {
    title: 'Five programs hold the rules',
    text: 'Accounts, permissions, price limits and billing live in public programs on the Internet Computer.',
    isBuilt: true,
    state: 'Built and tested',
  },
  {
    title: 'A bridge asks Akash for bids',
    text: 'It publishes your request, takes the best bid below your limit and reports the price back.',
    isBuilt: false,
    state: 'Not built yet',
  },
  {
    title: 'A data center runs your containers',
    text: 'You get a web address and pay for the hours you use. Close it, and the charges stop.',
    isBuilt: false,
    state: 'Not connected yet',
  },
];

const METHOD_COLUMNS = [{ label: 'Method' }, { label: 'Data' }, { label: 'Who may call it' }];

export function ArchitectureExplorer() {
  const [selectedId, setSelectedId] = useState<CanisterSpec['id']>('compute');
  const selected = PROTOCOL_28_CANISTERS.find(({ id }) => id === selectedId) ?? PROTOCOL_28_CANISTERS[0];

  return (
    <main className="container page" tabIndex={-1}>
      <div className="section-header">
        <h1 className="section-title">How LEMNIS is built</h1>
        <p className="section-subtitle">
          Your containers run on Akash, where data centers compete on price. The rules about money and access live in
          public programs on the Internet Computer, together called Protocol 28.
        </p>
      </div>

      <Steps />

      <h2 className="section-title">The five programs</h2>
      <div role="group" aria-label="Programs" className="row-wrap canister-tabs">
        {PROTOCOL_28_CANISTERS.map(({ id, name }) => (
          <button
            key={id}
            id={`canister-tab-${id}`}
            type="button"
            className="btn btn-secondary btn-sm"
            aria-pressed={id === selectedId}
            onClick={() => setSelectedId(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <CanisterPanel canister={selected} />
      <p className="field-hint">
        The project’s tests compile these programs and call them as an owner, a stranger and someone who is not signed
        in. Nobody outside the project has reviewed them yet.
      </p>
    </main>
  );
}

function Steps() {
  return (
    <ol className="grid-4 flow">
      {STEPS.map(({ title, text, isBuilt, state }) => (
        <li key={title} className="sheet sheet-pad stack-sm">
          <h2 className="panel-title">{title}</h2>
          <p>{text}</p>
          <span className={isBuilt ? 'badge badge-emerald' : 'badge badge-neutral'}>{state}</span>
        </li>
      ))}
    </ol>
  );
}

function CanisterPanel({ canister: { name, file, role, methods, rules } }: { canister: CanisterSpec }) {
  return (
    <section className="sheet sheet-pad stack-md" aria-label={name}>
      <div>
        <h3 className="panel-title">{name}</h3>
        <p>{role}</p>
        <p className="field-hint mono">{file}</p>
      </div>
      <div className="grid-2 align-start">
        <DataTable
          caption={`Methods of ${name}`}
          columns={METHOD_COLUMNS}
          rows={methods.map((method) => ({
            key: method.name,
            cells: [<code>{method.name}</code>, method.kind === 'query' ? 'Reads' : 'Writes', method.who],
          }))}
        />
        <ul className="icon-list">
          {rules.map((rule) => (
            <li key={rule}>
              <CheckCircle2 size={17} className="icon-good" aria-hidden="true" />
              <span>{rule}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
