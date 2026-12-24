import { useEffect, useState } from 'react';
import {
  CreditCard,
  Database,
  HardDrive,
  LayoutDashboard,
  RotateCcw,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { type ConsoleTab, hrefOf } from '../../routes';
import { type Persona, loadProtocol28State, resetProtocol28State, saveProtocol28State } from '../../runtime/protocol28Store';
import { DEMO_PERSONAS } from '../../runtime/sampleData';
import { BillingSection } from './BillingSection';
import { ComputeSection } from './ComputeSection';
import { DatabaseSection } from './DatabaseSection';
import { IdentitySection } from './IdentitySection';
import { OverviewSection } from './OverviewSection';
import { RuleChecksSection } from './RuleChecksSection';
import { StorageSection } from './StorageSection';
import type { Notice, RunOp } from './section';

interface ConsoleAppProps {
  tab: ConsoleTab;
  manifestYaml: string;
  onYamlChange: (yaml: string) => void;
}

const TABS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'compute', label: 'Containers', Icon: Server },
  { id: 'identity', label: 'Team', Icon: Users },
  { id: 'storage', label: 'Files', Icon: HardDrive },
  { id: 'database', label: 'Database', Icon: Database },
  { id: 'billing', label: 'Billing', Icon: CreditCard },
  { id: 'audit', label: 'Rule checks', Icon: ShieldCheck },
] as const;

const GOOD_NEWS_MS = 6_000;

export function ConsoleApp({ tab, manifestYaml, onYamlChange }: ConsoleAppProps) {
  const { state, run, startOver, notice, setNotice } = useDemo();
  const [persona, setPersona] = useState<Persona>(DEMO_PERSONAS[0]);
  useEffect(() => setNotice(null), [tab, persona, setNotice]);

  const section = { state, persona, run };
  return (
    <div className="console-shell">
      <ConsoleNav tab={tab} />
      <main className="console-main" tabIndex={-1}>
        <div className="console-topbar">
          <h1 className="console-title">Demo console</h1>
          <PersonaPicker persona={persona} onChange={setPersona} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={startOver}>
            <RotateCcw size={14} aria-hidden="true" /> Start over
          </button>
        </div>
        <p className="callout callout-amber demo-banner">
          This is a demo with sample data that stays in your browser. Nothing is deployed and nobody is charged.
        </p>
        {/* A new person starts with empty forms and their own selection. */}
        <div key={persona.id}>
          {tab === 'overview' && <OverviewSection state={state} persona={persona} />}
          {tab === 'compute' && <ComputeSection {...section} yaml={manifestYaml} onYamlChange={onYamlChange} />}
          {tab === 'identity' && <IdentitySection {...section} />}
          {tab === 'storage' && <StorageSection {...section} />}
          {tab === 'database' && <DatabaseSection {...section} />}
          {tab === 'billing' && <BillingSection {...section} />}
          {tab === 'audit' && <RuleChecksSection />}
        </div>
      </main>
      <NoticeToast notice={notice} onDismiss={() => setNotice(null)} />
    </div>
  );
}

/** The demo's data, kept in this browser, and what the last action did to it. */
function useDemo() {
  const [state, setState] = useState(loadProtocol28State);
  const [notice, setNotice] = useState<Notice | null>(null);

  // What went right also shows on the page itself. A refusal shows only here, so it stays until it is dismissed.
  useEffect(() => {
    if (!notice?.ok) return undefined;
    const timer = setTimeout(() => setNotice(null), GOOD_NEWS_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const run: RunOp = (result, describe) => {
    if (!result.ok) {
      setNotice({ ok: false, text: `Refused. ${result.error}` });
      return false;
    }
    setState(result.value.state);
    saveProtocol28State(result.value.state);
    const outcome = describe(result.value);
    setNotice(typeof outcome === 'string' ? { ok: true, text: outcome } : outcome);
    return true;
  };

  function startOver() {
    setState(resetProtocol28State());
    setNotice({ ok: true, text: 'Back to the sample data.' });
  }

  return { state, run, startOver, notice, setNotice };
}

function ConsoleNav({ tab }: { tab: ConsoleTab }) {
  return (
    <nav className="console-nav" aria-label="Demo console">
      {TABS.map(({ id, label, Icon }) => (
        <a
          key={id}
          id={`console-nav-${id}`}
          className="console-nav-item"
          href={hrefOf('console', id)}
          aria-current={tab === id ? 'page' : undefined}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  );
}

function PersonaPicker({ persona, onChange }: { persona: Persona; onChange: (persona: Persona) => void }) {
  return (
    <div className="persona-picker">
      <label htmlFor="persona-select" className="field-label">
        Signed in as
      </label>
      <select
        id="persona-select"
        className="select"
        value={persona.id}
        aria-describedby="persona-hint"
        onChange={(event) => onChange(DEMO_PERSONAS.find(({ id }) => id === event.target.value) ?? DEMO_PERSONAS[0])}
      >
        {DEMO_PERSONAS.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <p id="persona-hint" className="field-hint">
        {persona.description}
      </p>
    </div>
  );
}

/** Always on the page, because screen readers only announce changes inside a region they already know. */
function NoticeToast({ notice, onDismiss }: { notice: Notice | null; onDismiss: () => void }) {
  return (
    <div role="status" aria-label="Last action" className="toast-region">
      {notice && (
        <div className={notice.ok ? 'toast callout callout-emerald' : 'toast callout callout-danger'}>
          <p className="pre-line">{notice.text}</p>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={onDismiss}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
