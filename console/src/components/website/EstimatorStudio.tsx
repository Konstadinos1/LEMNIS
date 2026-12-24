import { type ReactNode, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import {
  DEFAULT_MARKUP_PERCENT,
  MAX_MARKUP_PERCENT,
  type ProjectSavingsEstimate,
  createStarterManifestYaml,
  estimateProjectSavings,
  generateAkashSdl,
  parseLemnisYaml,
} from '@lemnis/sdk';
import { formatDay } from '../../runtime/format';
import { ManifestEditor } from '../shared/ManifestEditor';
import { AkashFile } from './AkashFile';
import { AwsServerField, isKnownServer } from './AwsServerField';
import { DownloadButton } from './DownloadButton';
import { EstimateTable } from './EstimateTable';
import { SavingsSummary } from './SavingsSummary';

interface EstimatorStudioProps {
  yaml: string;
  onYamlChange: (yaml: string) => void;
  onTryInConsole: (yaml: string) => void;
}

type Outcome = { estimate: ProjectSavingsEstimate; sdl: string; warnings: string[] } | { mistake: string };

export function EstimatorStudio({ yaml, onYamlChange, onTryInConsole }: EstimatorStudioProps) {
  const [markup, setMarkup] = useState(DEFAULT_MARKUP_PERCENT);
  const outcome = useMemo(() => calculate(yaml, markup), [yaml, markup]);
  const isValid = 'estimate' in outcome;

  return (
    <main className="container page" tabIndex={-1}>
      <Intro />
      <div className="stack-lg">
        <ServerPicker onPick={onYamlChange} />
        <div className="grid-2 align-start">
          <section className="sheet sheet-pad stack-sm" aria-label="Your services">
            <ManifestEditor
              id="manifest-editor"
              yaml={yaml}
              onChange={onYamlChange}
              rows={22}
              mistake={isValid ? undefined : outcome.mistake}
            />
            {isValid && <Warnings warnings={outcome.warnings} />}
            <DownloadButton filename="lemnis.yaml" content={yaml} />
          </section>
          <section className="sheet sheet-pad stack-md" aria-label="Your saving">
            {isValid ? (
              <Saving estimate={outcome.estimate}>
                <MarkupSlider markup={markup} onChange={setMarkup} />
                <button type="button" className="btn btn-accent" onClick={() => onTryInConsole(yaml)}>
                  Try it in the demo console <ArrowRight size={15} aria-hidden="true" />
                </button>
              </Saving>
            ) : (
              <p className="empty-note">Your saving appears here once lemnis.yaml has no mistakes.</p>
            )}
          </section>
        </div>
        {isValid && <Details estimate={outcome.estimate} sdl={outcome.sdl} />}
      </div>
    </main>
  );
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

function calculate(yaml: string, markup: number): Outcome {
  try {
    const { manifest, warnings } = parseLemnisYaml(yaml);
    return { estimate: estimateProjectSavings(manifest, markup), sdl: generateAkashSdl(manifest, markup), warnings };
  } catch (error) {
    return { mistake: error instanceof Error ? error.message : String(error) };
  }
}

function ServerPicker({ onPick }: { onPick: (yaml: string) => void }) {
  const [server, setServer] = useState('m7i.large');
  return (
    <form
      className="sheet sheet-pad server-picker"
      onSubmit={(event) => {
        event.preventDefault();
        onPick(createStarterManifestYaml('my-app', { awsInstance: server }));
      }}
    >
      <AwsServerField value={server} onChange={setServer} />
      <button type="submit" className="btn btn-secondary" disabled={!isKnownServer(server)}>
        Use this server
      </button>
    </form>
  );
}

function Saving({ estimate, children }: { estimate: ProjectSavingsEstimate; children: ReactNode }) {
  const { project, notes, awsPricesPublished, akashPricesCheckedAt } = estimate;
  return (
    <>
      <h2 className="panel-title">Each month, {project} would cost</h2>
      <SavingsSummary estimate={estimate} />
      {children}
      <h3 className="panel-title">Good to know</h3>
      <ul className="plain-list">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>
          AWS prices were published {formatDay(awsPricesPublished)}. Akash prices were checked{' '}
          {formatDay(akashPricesCheckedAt)}.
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
