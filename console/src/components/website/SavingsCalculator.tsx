import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  CLOUDS,
  type CloudId,
  type ProjectSavingsEstimate,
  createStarterManifestYaml,
  estimateProjectSavings,
  isKnownServer,
  parseLemnisYaml,
} from '@lemnis/sdk';
import { formatDay } from '../../runtime/format';
import { type ServerChoice, chosenServer, firstChoice } from '../../runtime/serverChoice';
import { CloudServerField } from './CloudServerField';
import { SavingsSummary } from './SavingsSummary';

const AMOUNTS = [
  { name: 'storageGiB', label: () => 'Disk', unit: 'GiB', max: 2_048 },
  { name: 'egressGiB', label: () => 'Traffic to the internet', unit: 'GiB a month', max: 1_000_000 },
  { name: 'readBackGiB', label: (cloud: CloudId) => `Data read from ${CLOUDS[cloud].name}`, unit: 'GiB a month', max: 1_000_000 },
] as const;

type Amounts = Record<(typeof AMOUNTS)[number]['name'], string>;

interface Question {
  choice: ServerChoice;
  amounts: Amounts;
}

interface Answer {
  server: string;
  yaml: string;
  estimate: ProjectSavingsEstimate;
}

const TYPICAL_API: Question = { choice: firstChoice(), amounts: { storageGiB: '20', egressGiB: '500', readBackGiB: '50' } };

export function SavingsCalculator({ onOpenEstimate }: { onOpenEstimate: (yaml: string) => void }) {
  const [question, setQuestion] = useState(TYPICAL_API);
  // The last answer stays up while a field is half typed, so the page does not jump.
  const [answer, setAnswer] = useState(() => calculate(TYPICAL_API));
  const mistake = mistakeIn(question);

  function change(part: Partial<Question>) {
    const next = { ...question, ...part };
    setQuestion(next);
    const isComplete = isKnownServer(next.choice.cloud, chosenServer(next.choice)) && mistakeIn(next) === null;
    if (isComplete) setAnswer(calculate(next));
  }

  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="calculator-title">
      <h2 id="calculator-title" className="panel-title">
        What would one server cost?
      </h2>
      <CloudServerField choice={question.choice} onChange={(choice) => change({ choice })} />
      <AmountFields {...question} onChange={(amounts) => change({ amounts })} />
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

function AmountFields({ choice, amounts, onChange }: Question & { onChange: (amounts: Amounts) => void }) {
  return (
    <div className="amount-fields">
      {AMOUNTS.map(({ name, label, unit, max }) => (
        <label key={name} className="field">
          <span className="field-label">{label(choice.cloud)}</span>
          <input
            type="number"
            className="input tabular"
            min={0}
            max={max}
            value={amounts[name]}
            onChange={(event) => onChange({ ...amounts, [name]: event.target.value })}
          />
          <span className="field-hint">{unit}</span>
        </label>
      ))}
    </div>
  );
}

function Result({ answer: { server, estimate } }: { answer: Answer }) {
  const note = noteOn(estimate);
  const [{ cloud, pricesPublished }] = estimate.clouds;
  return (
    <section aria-label="Estimated saving" className="stack-sm">
      <SavingsSummary estimate={estimate} />
      {note && <p className="callout callout-amber">{note}</p>}
      {estimate.totalCloudThreeYearMonthlyUsd === null && (
        <p className="field-hint">We have no 3-year price for this server. With a contract it would usually cost less.</p>
      )}
      <p className="field-hint">
        An estimate for {server} until a provider bids. {CLOUDS[cloud].name} prices of {formatDay(pricesPublished)}, Akash prices checked{' '}
        {formatDay(estimate.akashPricesCheckedAt)}.
      </p>
    </section>
  );
}

/** Your price limit is set per server, before traffic, so a good total can still be refused. */
function noteOn({ services: [server], totalSavedMonthlyUsd }: ProjectSavingsEstimate): string | null {
  if (!server.belowTargetSavings || totalSavedMonthlyUsd <= 0) return null;
  return server.savedMonthlyUsd <= 0
    ? `This server alone is cheaper on ${CLOUDS[server.cloud].name}; the saving comes from its traffic. LEMNIS would run it only if you raise your price limit.`
    : 'This server alone saves less than half. LEMNIS would run it only if a provider bids lower, or if you raise your price limit.';
}

function mistakeIn({ choice, amounts }: Question): string | null {
  for (const { name, label, max } of AMOUNTS) {
    const amount = amounts[name].trim() === '' ? NaN : Number(amounts[name]);
    if (!Number.isInteger(amount) || amount < 0 || amount > max) {
      return `${label(choice.cloud)}: enter a whole number from 0 to ${max.toLocaleString('en-US')}.`;
    }
  }
  return null;
}

function calculate({ choice, amounts }: Question): Answer {
  const server = chosenServer(choice).trim();
  const yaml = createStarterManifestYaml('my-app', {
    cloud: choice.cloud,
    server,
    storageGiB: Number(amounts.storageGiB),
    egressGiB: Number(amounts.egressGiB),
    readBackGiB: Number(amounts.readBackGiB),
  });
  return { server, yaml, estimate: estimateProjectSavings(parseLemnisYaml(yaml).manifest) };
}
