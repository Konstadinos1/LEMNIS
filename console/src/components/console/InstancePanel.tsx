import { useState } from 'react';
import { formatCycles } from '../../runtime/format';
import { type ComputeInstanceRecord, type InstanceStatus, opCreateInstance, opMutateInstance } from '../../runtime/protocol28Store';
import { DataTable } from '../shared/DataTable';
import type { SectionProps } from './section';

const MIB = 1024 * 1024;
const TRILLION = 1e12;
const MEMORY_SIZES = [
  { mib: 128, label: '128 MiB' },
  { mib: 512, label: '512 MiB' },
  { mib: 2_048, label: '2 GiB' },
  { mib: 8_192, label: '8 GiB' },
];
const COLUMNS = [
  { label: 'Instance' },
  { label: 'State' },
  { label: 'Memory', numeric: true },
  { label: 'Cycles', numeric: true },
  { label: 'Action', numeric: true },
];
const START = { action: 'start', label: 'Start', done: 'is running' } as const;
const STOP = { action: 'stop', label: 'Stop', done: 'is stopped' } as const;
const TERMINATE = { action: 'terminate', label: 'Terminate', done: 'is terminated and can never start again' } as const;
const ACTIONS: Partial<Record<InstanceStatus, ReadonlyArray<typeof START | typeof STOP | typeof TERMINATE>>> = {
  running: [STOP, TERMINATE],
  stopped: [START, TERMINATE],
};
const STATE_TONES: Record<InstanceStatus, string> = {
  running: 'badge-emerald',
  stopped: 'badge-amber',
  terminated: 'badge-danger',
};

export function InstancePanel(props: SectionProps) {
  const mine = Object.values(props.state.instances)
    .filter((instance) => instance.owner === props.persona.principal)
    .reverse(); // newest first
  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="instances-title">
      <div>
        <h2 id="instances-title" className="panel-title">
          Instances on the Internet Computer
        </h2>
        <p className="field-hint">Small programs next to your containers. They are paid in cycles, the network’s own fuel.</p>
      </div>
      <CreateInstanceForm {...props} />
      <DataTable
        caption="Instances"
        columns={COLUMNS}
        rows={mine.map((instance) => ({
          key: instance.id,
          cells: [
            <strong>{instance.id}</strong>,
            <span className={`badge ${STATE_TONES[instance.status]}`}>{instance.status}</span>,
            `${instance.memoryBytes / MIB} MiB`,
            formatCycles(instance.cyclesBalance),
            instance.status in ACTIONS ? <Actions {...props} instance={instance} /> : null,
          ],
        }))}
        whenEmpty="No instances yet."
      />
    </section>
  );
}

function CreateInstanceForm({ state, persona, run }: SectionProps) {
  const [memoryMiB, setMemoryMiB] = useState(512);
  const [cyclesT, setCyclesT] = useState('2');
  function create(event: React.FormEvent) {
    event.preventDefault();
    run(opCreateInstance(state, persona, memoryMiB * MIB, Number(cyclesT) * TRILLION), ({ instance }) => `${instance.id} is running.`);
  }
  return (
    <form onSubmit={create} className="inline-form">
      <label className="field">
        <span className="field-label">Memory</span>
        <select className="select" value={memoryMiB} onChange={(event) => setMemoryMiB(Number(event.target.value))}>
          {MEMORY_SIZES.map(({ mib, label }) => (
            <option key={mib} value={mib}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Cycles, in trillions</span>
        <input
          type="number"
          className="input tabular"
          min={0}
          step="any"
          value={cyclesT}
          onChange={(event) => setCyclesT(event.target.value)}
        />
      </label>
      <button id="btn-create-icp-instance" type="submit" className="btn btn-primary">
        Create instance
      </button>
    </form>
  );
}

function Actions({ state, persona, run, instance: { id, status } }: SectionProps & { instance: ComputeInstanceRecord }) {
  return (
    <div className="row-wrap action-group">
      {ACTIONS[status]?.map(({ action, label, done }) => (
        <button
          key={action}
          type="button"
          className={action === 'terminate' ? 'btn btn-danger btn-sm' : 'btn btn-secondary btn-sm'}
          onClick={() => run(opMutateInstance(state, persona, id, action), () => `${id} ${done}.`)}
        >
          {label} <span className="visually-hidden">{id}</span>
        </button>
      ))}
    </div>
  );
}
