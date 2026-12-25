import type { CloudId } from '@lemnis/sdk';
import { type ManifestPreset, manifestPresets } from '../../data/manifestPresets';

interface ManifestEditorProps {
  id: string;
  /** Where the services of the examples run today. */
  cloud: CloudId;
  yaml: string;
  onChange: (yaml: string) => void;
  rows: number;
  mistake?: string;
}

export function ManifestEditor({ id, cloud, yaml, onChange, rows, mistake }: ManifestEditorProps) {
  const examples = manifestPresets(cloud);
  const example = examples.find((preset) => preset.yaml === yaml);
  return (
    <div className="stack-sm">
      <div className="row-between">
        <label htmlFor={id} className="mono editor-label">
          lemnis.yaml
        </label>
        <Examples all={examples} current={example} onPick={onChange} />
      </div>
      {example && <p className="field-hint">{example.tagline}.</p>}
      <textarea
        id={id}
        className="textarea textarea-code"
        rows={rows}
        value={yaml}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={mistake !== undefined}
        aria-describedby={mistake ? `${id}-mistake` : undefined}
        spellCheck={false}
      />
      {mistake && (
        <p id={`${id}-mistake`} role="alert" className="callout callout-danger pre-line">
          {mistake}
        </p>
      )}
    </div>
  );
}

interface ExamplesProps {
  all: readonly ManifestPreset[];
  current: ManifestPreset | undefined;
  onPick: (yaml: string) => void;
}

function Examples({ all, current, onPick }: ExamplesProps) {
  return (
    <div role="group" aria-label="Examples" className="row-wrap">
      <span className="field-hint">Examples:</span>
      {all.map((preset) => (
        <button
          key={preset.id}
          type="button"
          className="btn btn-secondary btn-sm"
          aria-pressed={preset === current}
          onClick={() => onPick(preset.yaml)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  );
}
