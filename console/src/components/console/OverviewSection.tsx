import { savedPercent } from '@lemnis/sdk';
import { hrefOf } from '../../routes';
import { formatMicroUsd, formatMonthly } from '../../runtime/format';
import type { DeploymentRecord } from '../../runtime/protocol28Store';
import { DataTable } from '../shared/DataTable';
import { PriceBars } from '../shared/PriceBars';
import { Stat } from '../shared/Stat';
import { Address } from './Address';
import { CloudPrice } from './CloudPrice';
import type { SectionProps } from './section';

const HOURS_PER_DAY = 24;
const MICRO_USD_PER_USD = 1_000_000;
const COLUMNS = [
  { label: 'Service' },
  { label: 'Address' },
  { label: 'Your cloud / month', numeric: true },
  { label: 'You pay / month', numeric: true },
  { label: 'Saved', numeric: true },
];

export function OverviewSection({ state, persona }: Pick<SectionProps, 'state' | 'persona'>) {
  const running = Object.values(state.deployments).filter(
    (dep) => dep.owner === persona.principal && dep.state === 'active',
  );
  const { creditsMicroUsd: credit = 0, spentMicroUsd: spent = 0, cloudEquivalentMicroUsd: cloud = 0 } =
    state.accounts[persona.principal] ?? {};
  const hourly = running.reduce((total, dep) => total + (dep.actualHourlyMicroUsd ?? 0), 0);

  return (
    <div className="stack-lg">
      <dl className="grid-3">
        <Stat label="Credit left" value={formatMicroUsd(credit)} hint={daysLeft(credit, hourly)} />
        <Stat label="You pay now" value={`${formatMonthly(hourly)} a month`} />
        <Stat
          label="Saved so far"
          value={formatMicroUsd(cloud - spent)}
          hint={cloud > 0 ? `${savedPercent(cloud, spent)}% less than your cloud’s list price` : undefined}
        />
      </dl>
      {cloud > 0 && <SpentPanel cloud={cloud} spent={spent} />}
      <section className="sheet sheet-pad stack-sm" aria-labelledby="running-title">
        <div className="row-between">
          <h2 id="running-title" className="panel-title">
            Running containers
          </h2>
          <a className="btn btn-accent btn-sm" href={hrefOf('console', 'compute')}>
            Deploy a container
          </a>
        </div>
        <DataTable
          caption="Running containers"
          columns={COLUMNS}
          rows={running.map(toRow)}
          whenEmpty="No containers are running."
        />
      </section>
    </div>
  );
}

function SpentPanel({ cloud, spent }: { cloud: number; spent: number }) {
  return (
    <section className="sheet sheet-pad stack-sm" aria-labelledby="spent-title">
      <h2 id="spent-title" className="panel-title">
        Spent so far
      </h2>
      <PriceBars
        bars={[
          { label: 'Your cloud would have charged', usd: cloud / MICRO_USD_PER_USD },
          { label: 'You paid LEMNIS', usd: spent / MICRO_USD_PER_USD, isLemnis: true },
        ]}
      />
    </section>
  );
}

function toRow(dep: DeploymentRecord) {
  const paid = dep.actualHourlyMicroUsd ?? 0;
  return {
    key: dep.id,
    cells: [
      <>
        <strong>{dep.service}</strong> <span className="cell-note">{dep.project}</span>
      </>,
      <Address uri={dep.providerUri} />,
      <CloudPrice dep={dep} />,
      formatMonthly(paid),
      `${savedPercent(dep.cloudHourlyMicroUsd, paid)}%`,
    ],
  };
}

function daysLeft(creditMicroUsd: number, hourlyMicroUsd: number): string | undefined {
  if (hourlyMicroUsd === 0) return undefined;
  return `Lasts about ${Math.floor(creditMicroUsd / (hourlyMicroUsd * HOURS_PER_DAY))} days at this rate`;
}
