import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { runRuleChecks } from '../../runtime/ruleChecks';
import { DataTable } from '../shared/DataTable';

const COLUMNS = [{ label: 'Rule' }, { label: 'Program' }, { label: 'Answer' }, { label: 'Result' }];

export function RuleChecksSection() {
  const [checks, setChecks] = useState(runRuleChecks);
  const passed = checks.filter((check) => check.passed).length;
  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="checks-title">
      <div className="row-between">
        <div>
          <h2 id="checks-title" className="panel-title">
            {passed} of {checks.length} passed
          </h2>
          <p className="field-hint">
            Each check tries to break a rule in this demo. The real programs have their own tests, which run on every
            change to the code.
          </p>
        </div>
        <button
          id="btn-rerun-security-probes"
          type="button"
          className="btn btn-secondary"
          onClick={() => setChecks(runRuleChecks())}
        >
          Run again
        </button>
      </div>
      <DataTable
        caption="Rule checks"
        columns={COLUMNS}
        rows={checks.map((check) => ({
          key: check.id,
          cells: [
            <strong>{check.title}</strong>,
            check.canister,
            check.detail,
            <Verdict passed={check.passed} />,
          ],
        }))}
      />
    </section>
  );
}

function Verdict({ passed }: { passed: boolean }) {
  const Icon = passed ? CheckCircle2 : XCircle;
  return (
    <span className={passed ? 'badge badge-emerald' : 'badge badge-danger'}>
      <Icon size={13} aria-hidden="true" /> {passed ? 'passed' : 'failed'}
    </span>
  );
}
