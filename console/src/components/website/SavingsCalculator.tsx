import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  type ProjectSavingsEstimate,
  createStarterManifestYaml,
  estimateProjectSavings,
  isKnownServer,
  parseLemnisYaml,
} from '@lemnis/sdk';
import { formatDay } from '../../runtime/format';
import { AwsServerField } from './AwsServerField';
import { SavingsSummary } from './SavingsSummary';

const AMOUNTS = [
  { name: 'storageGiB', label: 'Disk', unit: 'GiB', max: 2_048 },
  { name: 'egressGiB', label: 'Traffic to the internet', unit: 'GiB a month', max: 1_000_000 },
  { name: 'fromAwsGiB', label: 'Data read from AWS', unit: 'GiB a month', max: 1_000_000 },
] as const;

type Fields = Record<'awsInstance' | (typeof AMOUNTS)[number]['name'], string>;

interface Answer {
  yaml: string;
  estimate: ProjectSavingsEstimate;
}

const TYPICAL_API: Fields = { awsInstance: 'm7i.large', storageGiB: '20', egressGiB: '500', fromAwsGiB: '50' };

export function SavingsCalculator({ onOpenEstimate }: { onOpenEstimate: (yaml: string) => void }) {
  const [fields, setFields] = useState(TYPICAL_API);
  // The last answer stays up while a field is half typed, so the page does not jump.
  const [answer, setAnswer] = useState(() => calculate(TYPICAL_API));
  const mistake = mistakeIn(fields);

  function change(name: keyof Fields, value: string) {
    const next = { ...fields, [name]: value };
    setFields(next);
    if (isKnownServer('aws', next.awsInstance) && mistakeIn(next) === null) setAnswer(calculate(next));
  }

  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="calculator-title">
      <h2 id="calculator-title" className="panel-title">
        What would one server cost?
      </h2>
      <AwsServerField value={fields.awsInstance} onChange={(value) => change('awsInstance', value)} />
      <AmountFields fields={fields} onChange={change} />
      {mistake && (
        <p role="alert" className="field-error">
          {mistake}
        </p>
      )}
      <Result answer={answer} />
      <button type="button" className="btn btn-secondary" onClick={() => onOpenEstimate(answer.yaml)}>
        See the full estimate <ArrowRight size={15} aria-hidden="true" />
      </button>
    </section>
  );
}

function AmountFields({ fields, onChange }: { fields: Fields; onChange: (name: keyof Fields, value: string) => void }) {
  return (
    <div className="amount-fields">
      {AMOUNTS.map(({ name, label, unit, max }) => (
        <label key={name} className="field">
          <span className="field-label">{label}</span>
          <input
            type="number"
            className="input tabular"
            min={0}
            max={max}
            value={fields[name]}
            onChange={(event) => onChange(name, event.target.value)}
          />
          <span className="field-hint">{unit}</span>
        </label>
      ))}
    </div>
  );
}

function Result({ answer: { estimate } }: { answer: Answer }) {
  const note = noteOn(estimate);
  return (
    <section aria-label="Estimated saving" className="stack-sm">
      <SavingsSummary estimate={estimate} />
      {note && <p className="callout callout-amber">{note}</p>}
      <p className="field-hint">
        An estimate until a provider bids. AWS prices of {formatDay(estimate.awsPricesPublished)}, Akash prices checked{' '}
        {formatDay(estimate.akashPricesCheckedAt)}.
      </p>
    </section>
  );
}

/** Your price limit is set per server, before traffic, so a good total can still be refused. */
function noteOn({ services: [server], totalSavedMonthlyUsd }: ProjectSavingsEstimate): string | null {
  if (!server.belowTargetSavings || totalSavedMonthlyUsd <= 0) return null;
  return server.savedMonthlyUsd <= 0
    ? 'This server alone is cheaper on AWS; the saving comes from its traffic. LEMNIS would run it only if you raise your price limit.'
    : 'This server alone saves less than half. LEMNIS would run it only if a provider bids lower, or if you raise your price limit.';
}

function mistakeIn(fields: Fields): string | null {
  for (const { name, label, max } of AMOUNTS) {
    const amount = fields[name].trim() === '' ? NaN : Number(fields[name]);
    if (!Number.isInteger(amount) || amount < 0 || amount > max) {
      return `${label}: enter a whole number from 0 to ${max.toLocaleString('en-US')}.`;
    }
  }
  return null;
}

function calculate(fields: Fields): Answer {
  const yaml = createStarterManifestYaml('my-app', {
    awsInstance: fields.awsInstance,
    storageGiB: Number(fields.storageGiB),
    egressGiB: Number(fields.egressGiB),
    fromAwsGiB: Number(fields.fromAwsGiB),
  });
  return { yaml, estimate: estimateProjectSavings(parseLemnisYaml(yaml).manifest) };
}
