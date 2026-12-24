import { MANIFEST_PRESETS, type ManifestPreset } from '../../data/manifestPresets';

interface ManifestEditorProps {
  id: string;
  yaml: string;
  onChange: (yaml: string) => void;
  rows: number;
  mistake?: string;
}

export function ManifestEditor({ id, yaml, onChange, rows, mistake }: ManifestEditorProps) {
  const example = MANIFEST_PRESETS.find((preset) => preset.yaml === yaml);
  return (
    <div className="stack-sm">
      <div className="row-between">
        <label htmlFor={id} className="mono editor-label">
          lemnis.yaml
        </label>
        <Examples current={example} onPick={onChange} />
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

function Examples({ current, onPick }: { current: ManifestPreset | undefined; onPick: (yaml: string) => void }) {
  return (
    <div role="group" aria-label="Examples" className="row-wrap">
      <span className="field-hint">Examples:</span>
      {MANIFEST_PRESETS.map((preset) => (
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
