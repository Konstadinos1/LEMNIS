import { useId } from 'react';
import {
  CLOUDS,
  CLOUD_IDS,
  type CloudId,
  closestServers,
  cloudOf,
  completionsOf,
  findServer,
  isContainerService,
  isGpuServer,
  orList,
  serverNames,
  withArticle,
} from '@lemnis/sdk';
import { type ServerChoice, chosenServer, switchCloud } from '../../runtime/serverChoice';

const MAX_EXAMPLES = 3;

interface CloudServerFieldProps {
  choice: ServerChoice;
  onChange: (choice: ServerChoice) => void;
}

/** Which cloud, and which server there. */
export function CloudServerField({ choice, onChange }: CloudServerFieldProps) {
  const { cloud, servers } = choice;
  return (
    <>
      <CloudPicker cloud={cloud} onChange={(next) => onChange(switchCloud(choice, next))} />
      <ServerField
        cloud={cloud}
        value={chosenServer(choice)}
        onChange={(server) => onChange({ ...choice, servers: { ...servers, [cloud]: server } })}
      />
    </>
  );
}

function CloudPicker({ cloud, onChange }: { cloud: CloudId; onChange: (cloud: CloudId) => void }) {
  const name = useId();
  return (
    <fieldset className="cloud-picker">
      <legend className="field-label">Where does it run today?</legend>
      <div className="cloud-options">
        {CLOUD_IDS.map((id) => (
          <label key={id}>
            <input type="radio" name={name} value={id} checked={id === cloud} onChange={() => onChange(id)} />
            <span className="btn btn-secondary">{CLOUDS[id].name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ServerFieldProps {
  cloud: CloudId;
  value: string;
  onChange: (server: string) => void;
}

/** A text field rather than a menu, because people copy the name from their bill. */
function ServerField({ cloud, value, onChange }: ServerFieldProps) {
  const id = useId();
  const mistake = mistakeIn(cloud, value);
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        Server you run today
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
        {serverNames(cloud).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p id={`${id}-hint`} className={mistake ? 'field-error' : 'field-hint'} role={mistake ? 'alert' : undefined}>
        {mistake ?? hintFor(cloud, value)}
      </p>
    </div>
  );
}

function mistakeIn(cloud: CloudId, typed: string): string | null {
  if (completionsOf(cloud, typed).length > 0) return null;
  const { name, families } = CLOUDS[cloud];
  const owner = cloudOf(typed);
  if (owner) {
    const kind = isContainerService(owner, typed) ? 'service' : 'server';
    const ownerName = CLOUDS[owner].name;
    return `${typed.trim()} is ${withArticle(ownerName)} ${kind}. Choose ${ownerName} above, or type ${withArticle(name)} server.`;
  }
  if (isGpuServer(cloud, typed)) return 'This is a GPU server. The full estimate has an H100 example to start from.';
  const close = closestServers(cloud, typed);
  const suggestion = close.length > 0 ? `Try ${orList(close)}.` : `We know ${families}.`;
  return `We have no price for "${typed.trim()}". ${suggestion}`;
}

function hintFor(cloud: CloudId, typed: string): string {
  const server = findServer(cloud, typed);
  if (server) return `${server.vcpu} vCPU, ${server.memoryGiB} GiB of memory`;
  if (isContainerService(cloud, typed)) return 'Counted as 2 vCPU and 8 GiB. Change it in the full estimate.';
  return `Which one? For example ${examplesOf(cloud, typed).join(', ')}`;
}

/** The typical server comes first, because price lists start with old or tiny ones. */
function examplesOf(cloud: CloudId, typed: string): string[] {
  const names = completionsOf(cloud, typed);
  const { typicalServer } = CLOUDS[cloud];
  return [...names.filter((name) => name === typicalServer), ...names.filter((name) => name !== typicalServer)].slice(0, MAX_EXAMPLES);
}
