import { useId } from 'react';
import { closestServers, completionsOf, findServer, isContainerService, serverNames } from '@lemnis/sdk';

const MAX_COMPLETIONS = 3;

interface AwsServerFieldProps {
  value: string;
  onChange: (value: string) => void;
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
        {serverNames('aws').map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p id={`${id}-hint`} className={mistake ? 'field-error' : 'field-hint'} role={mistake ? 'alert' : undefined}>
        {mistake ?? hintFor(value)}
      </p>
    </div>
  );
}

function mistakeIn(value: string): string | null {
  if (completionsOf('aws', value).length > 0) return null;
  const close = closestServers('aws', value);
  const suggestion = close.length > 0 ? `Try ${close.join(' or ')}.` : 'Try a C, M, R or T instance, or fargate.';
  return `We have no price for "${value.trim()}". ${suggestion}`;
}

function hintFor(value: string): string {
  const instance = findServer('aws', value);
  if (instance) return `${instance.vcpu} vCPU, ${instance.memoryGiB} GiB of memory`;
  if (isContainerService('aws', value)) return 'Counted as 2 vCPU and 8 GiB. Change it in the full estimate.';
  return `Which one? For example ${completionsOf('aws', value).slice(0, MAX_COMPLETIONS).join(', ')}`;
}
