import { type ReactNode, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import {
  CLOUDS,
  DEFAULT_MARKUP_PERCENT,
  MAX_MARKUP_PERCENT,
  type ProjectSavingsEstimate,
  createStarterManifestYaml,
  estimateProjectSavings,
  generateAkashSdl,
  isKnownServer,
  parseLemnisYaml,
  runsOn,
} from '@lemnis/sdk';
import { formatDay } from '../../runtime/format';
import { type ServerChoice, chosenServer, firstChoice } from '../../runtime/serverChoice';
import { ManifestEditor } from '../shared/ManifestEditor';
import { AkashFile } from './AkashFile';
import { CloudServerField } from './CloudServerField';
import { DownloadButton } from './DownloadButton';
import { EstimateTable } from './EstimateTable';
import { SavingsSummary } from './SavingsSummary';

interface EstimatorStudioProps {
  yaml: string;
  onYamlChange: (yaml: string) => void;
  onTryInConsole: (yaml: string) => void;
}

interface Answer {
  estimate: ProjectSavingsEstimate;
  sdl: string;
  warnings: string[];
  /** The cloud and server the file already names. */
  choice: ServerChoice;
}

interface Outcome {
  answer: Answer | null;
  mistake?: string;
}

export function EstimatorStudio({ yaml, onYamlChange, onTryInConsole }: EstimatorStudioProps) {
  const [markup, setMarkup] = useState(DEFAULT_MARKUP_PERCENT);
  const { answer, mistake } = useOutcome(yaml, markup);
  const isOutdated = mistake !== undefined;

  return (
    <main className="container page" tabIndex={-1}>
      <Intro />
      <div className="stack-lg">
        <ServerPicker current={answer?.choice} onPick={onYamlChange} />
        <div className="grid-2 align-start">
          <section className="sheet sheet-pad stack-sm" aria-label="Your services">
            <ManifestEditor id="manifest-editor" yaml={yaml} onChange={onYamlChange} rows={22} mistake={mistake} />
            {answer && !isOutdated && <Warnings warnings={answer.warnings} />}
            <DownloadButton filename="lemnis.yaml" content={yaml} />
          </section>
          <section className="sheet sheet-pad stack-md" aria-label="Your saving">
            {answer ? (
              <Saving estimate={answer.estimate} isOutdated={isOutdated}>
                <MarkupSlider markup={markup} onChange={setMarkup} />
                <button type="button" className="btn btn-accent" disabled={isOutdated} onClick={() => onTryInConsole(yaml)}>
                  Try it in the demo console <ArrowRight size={15} aria-hidden="true" />
                </button>
              </Saving>
            ) : (
              <p className="empty-note">Your saving appears here once lemnis.yaml has no mistakes.</p>
            )}
          </section>
        </div>
        {answer && <Details estimate={answer.estimate} sdl={answer.sdl} />}
      </div>
    </main>
  );
}

/** The last answer stays up while the file is half typed, so the page does not jump. */
function useOutcome(yaml: string, markup: number): Outcome {
  const [goodYaml, setGoodYaml] = useState(yaml);
  const latest = useMemo(() => calculate(yaml, markup), [yaml, markup]);
  if (latest.answer && yaml !== goodYaml) setGoodYaml(yaml);
  return latest.answer ? latest : { ...calculate(goodYaml, markup), mistake: latest.mistake };
}

function calculate(yaml: string, markup: number): Outcome {
  try {
    const { manifest, warnings } = parseLemnisYaml(yaml);
    const origins = Object.values(manifest.services).map(runsOn);
    const { cloud, server } = origins.find((origin) => origin.server) ?? origins[0];
    const estimate = estimateProjectSavings(manifest, markup);
    return { answer: { estimate, sdl: generateAkashSdl(manifest, markup), warnings, choice: firstChoice(cloud, server) } };
  } catch (error) {
    return { answer: null, mistake: error instanceof Error ? error.message : String(error) };
  }
}

function Intro() {
  return (
    <div className="section-header">
      <h1 className="section-title">See what you would save</h1>
      <p className="section-subtitle">
        List your services in a lemnis.yaml file, or start from the server you run today. The calculation runs in your
        browser, and your file never leaves it.
      </p>
    </div>
  );
}

function ServerPicker({ current, onPick }: { current?: ServerChoice; onPick: (yaml: string) => void }) {
  const [choice, setChoice] = useState(current ?? firstChoice());
  const { cloud } = choice;
  const server = chosenServer(choice);
  return (
    <form
      className="sheet sheet-pad server-picker"
      onSubmit={(event) => {
        event.preventDefault();
        onPick(createStarterManifestYaml('my-app', { cloud, server }));
      }}
    >
      <CloudServerField choice={choice} onChange={setChoice} />
      <button type="submit" className="btn btn-secondary" disabled={!isKnownServer(cloud, server)}>
        Start from this server
      </button>
    </form>
  );
}

interface SavingProps {
  estimate: ProjectSavingsEstimate;
  isOutdated: boolean;
  children: ReactNode;
}

function Saving({ estimate, isOutdated, children }: SavingProps) {
  const { project, notes, clouds, akashPricesCheckedAt } = estimate;
  return (
    <>
      <div>
        <h2 className="panel-title">Each month, {project} would cost</h2>
        {isOutdated && <p className="field-hint">For your last version without mistakes.</p>}
      </div>
      <SavingsSummary estimate={estimate} />
      {children}
      <h3 className="panel-title">Good to know</h3>
      <ul className="plain-list">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>
          {clouds.map(({ cloud, pricesPublished }) => `${CLOUDS[cloud].name} prices were published ${formatDay(pricesPublished)}. `)}
          Akash prices were checked {formatDay(akashPricesCheckedAt)}.
        </li>
      </ul>
    </>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="callout callout-amber">
      <AlertTriangle size={16} aria-hidden="true" />
      <ul className="plain-list">
        {warnings.map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
    </div>
  );
}

function MarkupSlider({ markup, onChange }: { markup: number; onChange: (markup: number) => void }) {
  return (
    <div className="field">
      <label htmlFor="markup-slider" className="field-label">
        LEMNIS markup: <span className="tabular">{markup}%</span>
      </label>
      <input
        id="markup-slider"
        type="range"
        min={0}
        max={MAX_MARKUP_PERCENT}
        value={markup}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <p className="field-hint">
        Included in the LEMNIS price. We plan to add {DEFAULT_MARKUP_PERCENT}%, and the code allows {MAX_MARKUP_PERCENT}%
        at most.
      </p>
    </div>
  );
}

function Details({ estimate, sdl }: { estimate: ProjectSavingsEstimate; sdl: string }) {
  const [showsSdl, setShowsSdl] = useState(false);
  return (
    <section className="sheet sheet-pad stack-md" aria-label="Details">
      <div className="row-wrap">
        <button
          id="tab-estimate"
          type="button"
          className="btn btn-secondary btn-sm"
          aria-pressed={!showsSdl}
          onClick={() => setShowsSdl(false)}
        >
          Service by service
        </button>
        <button
          id="tab-sdl"
          type="button"
          className="btn btn-secondary btn-sm"
          aria-pressed={showsSdl}
          onClick={() => setShowsSdl(true)}
        >
          File for Akash
        </button>
      </div>
      {showsSdl ? <AkashFile key={sdl} sdl={sdl} project={estimate.project} /> : <EstimateTable estimate={estimate} />}
    </section>
  );
}
