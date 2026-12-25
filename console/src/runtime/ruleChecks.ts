import { MAX_MARKUP_PERCENT } from '@lemnis/sdk';
import {
  type OpResult,
  type Protocol28State,
  opChargeCycles,
  opCreateBucket,
  opDeployFromManifest,
  opMutateInstance,
  opRegisterUser,
  opSetMarkupBps,
  opUpdateRecord,
  opUploadObject,
} from './protocol28Store';
import { DEMO_PERSONAS, createInitialProtocol28State } from './sampleData';

export interface RuleCheck {
  id: string;
  canister: string;
  title: string;
  passed: boolean;
  detail: string;
}

const SMALL_SERVICE = 'project: rule-check\nservices:\n  api: { image: "nginx:1.27", cpu: 2, memory: 8Gi }\n';

type Verdict = Pick<RuleCheck, 'passed' | 'detail'>;
type Attempt = (state: Protocol28State) => Verdict;

const [OWNER, , STRANGER, ANONYMOUS] = DEMO_PERSONAS;

const CHECKS: ReadonlyArray<{ id: string; canister: string; title: string; attempt: Attempt }> = [
  {
    id: 'anonymous',
    canister: 'identity',
    title: 'Someone who is not signed in cannot register',
    attempt: (state) => refused(opRegisterUser(state, ANONYMOUS), 'Anonymous'),
  },
  {
    id: 'price-limit',
    canister: 'compute',
    title: 'A bid above your price limit is refused',
    attempt: (state) => bidRefused(opDeployFromManifest(state, OWNER, SMALL_SERVICE, true)),
  },
  {
    id: 'restart',
    canister: 'compute',
    title: 'A terminated instance cannot be restarted',
    attempt: (state) => {
      const terminated = opMutateInstance(state, OWNER, 'compute-0', 'terminate');
      return refused(terminated.ok ? opMutateInstance(terminated.value.state, OWNER, 'compute-0', 'start') : terminated, 'terminated');
    },
  },
  {
    id: 'charge',
    canister: 'billing',
    title: "A stranger cannot spend someone else's balance",
    attempt: (state) => refused(opChargeCycles(state, STRANGER, OWNER.principal, 1_000_000), 'authorized charger'),
  },
  {
    id: 'markup',
    canister: 'billing',
    title: `The markup cannot go above ${MAX_MARKUP_PERCENT}%`,
    attempt: (state) => refused(opSetMarkupBps(state, OWNER, MAX_MARKUP_PERCENT * 100 + 1), 'Markup'),
  },
  {
    id: 'bucket-name',
    canister: 'storage',
    title: 'A bucket name cannot point into another bucket',
    attempt: (state) => refused(opCreateBucket(state, STRANGER, 'app-config/sub'), 'Bucket name'),
  },
  {
    id: 'object-key',
    canister: 'storage',
    title: 'A file name cannot climb out of its bucket',
    attempt: (state) => refused(opUploadObject(state, OWNER, 'app-config', '../escape.txt', 'x', 'text/plain'), 'Object key'),
  },
  {
    id: 'record',
    canister: 'database',
    title: "A stranger cannot change someone else's record",
    attempt: (state) => refused(opUpdateRecord(state, STRANGER, 'feature_flags', 'rec-0', [['flag', 'changed']]), 'Not authorized'),
  },
];

/** Try to break each rule on a fresh copy of the sample data. */
export function runRuleChecks(): RuleCheck[] {
  const state = createInitialProtocol28State();
  return CHECKS.map(({ attempt, ...check }) => ({ ...check, ...attempt(state) }));
}

/** Passing means refused for the right reason, not just refused. */
function refused(result: OpResult<unknown>, reason: string): Verdict {
  return result.ok ? { passed: false, detail: 'It was allowed' } : { passed: result.error.includes(reason), detail: result.error };
}

function bidRefused(result: ReturnType<typeof opDeployFromManifest>): Verdict {
  if (!result.ok) return { passed: false, detail: result.error };
  const [deployment] = result.value.created;
  return { passed: deployment.state === 'failed', detail: deployment.lastError ?? 'It was accepted' };
}
