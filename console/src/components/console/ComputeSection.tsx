import { useState } from 'react';
import { savedPercent } from '@lemnis/sdk';
import { countOf, formatMonthly } from '../../runtime/format';
import {
  type DeploymentRecord,
  type DeploymentState,
  opCloseDeployment,
  opDeployFromManifest,
} from '../../runtime/protocol28Store';
import { cloudIn } from '../../runtime/serverChoice';
import { DataTable } from '../shared/DataTable';
import { ManifestEditor } from '../shared/ManifestEditor';
import { Address } from './Address';
import { CloudPrice } from './CloudPrice';
import { InstancePanel } from './InstancePanel';
import type { Notice, SectionProps } from './section';

interface ComputeSectionProps extends SectionProps {
  yaml: string;
  onYamlChange: (yaml: string) => void;
}

const COLUMNS = [
  { label: 'Service' },
  { label: 'State' },
  { label: 'Details' },
  { label: 'Your cloud / month', numeric: true },
  { label: 'You pay / month', numeric: true },
  { label: 'Action', numeric: true },
];
const STATE_BADGES: Partial<Record<DeploymentState, { label: string; tone: string }>> = {
  active: { label: 'running', tone: 'badge-emerald' },
  failed: { label: 'failed', tone: 'badge-danger' },
};

export function ComputeSection({ yaml, onYamlChange, ...props }: ComputeSectionProps) {
  const { state, persona, run } = props;
  const mine = Object.values(state.deployments)
    .filter((dep) => dep.owner === persona.principal)
    .reverse(); // newest first
  const close = ({ id, project, service }: DeploymentRecord) =>
    run(opCloseDeployment(state, persona, id), () => `${project}/${service} is closed. Its charges stop now.`);

  return (
    <div className="stack-lg">
      <DeployPanel {...props} yaml={yaml} onYamlChange={onYamlChange} />
      <section className="sheet sheet-pad stack-sm" aria-labelledby="containers-title">
        <h2 id="containers-title" className="panel-title">
          Containers
        </h2>
        <DataTable
          caption="Containers"
          columns={COLUMNS}
          rows={mine.map((dep) => ({ key: dep.id, cells: cellsOf(dep, () => close(dep)) }))}
          whenEmpty="No containers yet. Deploy one above."
        />
      </section>
      <InstancePanel {...props} />
    </div>
  );
}

function DeployPanel({ state, persona, run, yaml, onYamlChange }: ComputeSectionProps) {
  const [everyBidTooHigh, setEveryBidTooHigh] = useState(false);
  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="deploy-title">
      <div>
        <h2 id="deploy-title" className="panel-title">
          Deploy containers
        </h2>
        <p className="field-hint">The demo asks for bids at the estimator’s prices and refuses any above your limit.</p>
      </div>
      <ManifestEditor id="console-deploy-yaml" cloud={cloudIn(yaml)} yaml={yaml} onChange={onYamlChange} rows={12} />
      <div className="row-between">
        <label className="checkbox">
          <input type="checkbox" checked={everyBidTooHigh} onChange={(event) => setEveryBidTooHigh(event.target.checked)} />
          Pretend every provider bids above my limit
        </label>
        <button
          id="btn-submit-deployment"
          type="button"
          className="btn btn-accent"
          onClick={() => run(opDeployFromManifest(state, persona, yaml, everyBidTooHigh), describeDeploy)}
        >
          Deploy
        </button>
      </div>
    </section>
  );
}

function describeDeploy({ created }: { created: DeploymentRecord[] }): string | Notice {
  const failed = created.filter((dep) => dep.state === 'failed');
  const running = created.length - failed.length;
  const good = running > 0 ? [`${countOf(running, 'service')} ${running === 1 ? 'is' : 'are'} running.`] : [];
  const bad = failed.map((dep) => `${dep.service}: ${dep.lastError}`);
  return { ok: failed.length === 0, text: [...good, ...bad].join('\n') };
}

function cellsOf(dep: DeploymentRecord, onClose: () => void) {
  const { label, tone } = STATE_BADGES[dep.state] ?? { label: dep.state, tone: 'badge-neutral' };
  const isActive = dep.state === 'active';
  const paid = isActive ? dep.actualHourlyMicroUsd : null;
  const gpus = dep.gpuCount > 0 ? `, ${countOf(dep.gpuCount, 'GPU')}` : '';
  return [
    <>
      <strong>
        {dep.project}/{dep.service}
      </strong>{' '}
      <span className="cell-note">
        {dep.image}, {dep.cpuMilli / 1000} vCPU, {dep.memoryMiB / 1024} GiB{gpus}
      </span>
    </>,
    <span className={`badge ${tone}`}>{label}</span>,
    isActive ? <Address uri={dep.providerUri} /> : dep.lastError,
    <CloudPrice dep={dep} />,
    paid === null ? null : (
      <>
        {formatMonthly(paid)} <span className="cell-note">{savedPercent(dep.cloudHourlyMicroUsd, paid)}% less</span>
      </>
    ),
    isActive ? (
      <button type="button" className="btn btn-danger btn-sm" onClick={onClose}>
        Close <span className="visually-hidden">{`${dep.project}/${dep.service}`}</span>
      </button>
    ) : null,
  ];
}
