interface StatProps {
  label: string;
  value: string;
  hint?: string;
}

/** Goes inside a <dl>. */
export function Stat({ label, value, hint }: StatProps) {
  return (
    <div className="sheet sheet-pad stat">
      <dt>{label}</dt>
      <dd className="stat-value tabular">{value}</dd>
      {hint && <dd className="field-hint">{hint}</dd>}
    </div>
  );
}
