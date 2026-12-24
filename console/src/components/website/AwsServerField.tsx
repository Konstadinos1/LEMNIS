import { useId } from 'react';
import { AWS_INSTANCES, FARGATE, closestInstances, findAwsInstance } from '@lemnis/sdk';

const SERVER_NAMES = [FARGATE, ...AWS_INSTANCES.map((instance) => instance.id)];
const MAX_COMPLETIONS = 3;

interface AwsServerFieldProps {
  value: string;
  onChange: (value: string) => void;
}

export function isKnownServer(name: string): boolean {
  return SERVER_NAMES.includes(normalize(name));
}

/** A text field rather than a menu, because people copy the name from their AWS bill. */
export function AwsServerField({ value, onChange }: AwsServerFieldProps) {
  const id = useId();
  const mistake = mistakeIn(value);
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        AWS server you run today
      </label>
      <input
        id={id}
        className="input mono"
        list={`${id}-names`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={mistake !== null}
        aria-describedby={`${id}-hint`}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
      />
      <datalist id={`${id}-names`}>
        {SERVER_NAMES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p id={`${id}-hint`} className={mistake ? 'field-error' : 'field-hint'} role={mistake ? 'alert' : undefined}>
        {mistake ?? hintFor(value)}
      </p>
    </div>
  );
}

function normalize(name: string): string {
  return name.toLowerCase().trim();
}

/** A name that could still become a known one is unfinished, not wrong. */
function completionsOf(value: string): string[] {
  return SERVER_NAMES.filter((name) => name.startsWith(normalize(value)));
}

function mistakeIn(value: string): string | null {
  if (completionsOf(value).length > 0) return null;
  const close = closestInstances(value);
  const suggestion = close.length > 0 ? `Try ${close.join(' or ')}.` : `Try a C, M, R or T instance, or ${FARGATE}.`;
  return `We have no price for "${value.trim()}". ${suggestion}`;
}

function hintFor(value: string): string {
  const instance = findAwsInstance(value);
  if (instance) return `${instance.vcpu} vCPU, ${instance.memoryGiB} GiB of memory`;
  if (normalize(value) === FARGATE) return 'Counted as 2 vCPU and 8 GiB. Change it in the full estimate.';
  return `Which one? For example ${completionsOf(value).slice(0, MAX_COMPLETIONS).join(', ')}`;
}
