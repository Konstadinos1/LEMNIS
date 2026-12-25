/**
 * Sample data for the demo console. Every price and total comes from the
 * estimator, and names use ".example" so nobody can take them for real services.
 */
import { DEFAULT_CLOUD, DEFAULT_MARKUP_PERCENT, USD_PER_TRILLION_CYCLES, usdToMicroUsd } from '@lemnis/sdk';
import { manifestPresets } from '../data/manifestPresets';
import type {
  BillingAccountRecord,
  BucketRecord,
  ComputeInstanceRecord,
  DbTableRecord,
  DeploymentRecord,
  OrganizationRecord,
  Persona,
  Protocol28State,
  UsageLedgerRecord,
} from './protocol28Store';
import { quoteManifest, settleAuction } from './simulatedAuction';

export const ANONYMOUS_PRINCIPAL = '2vxsx-fae';

export const DEMO_PERSONAS: readonly Persona[] = [
  {
    id: 'controller',
    label: 'Account owner',
    principal: 'k47ab-7qaaa-aaaaa-qaac4-cai',
    isController: true,
    isAnonymous: false,
    description: 'Owns the sample account and runs the platform, so can also add credit and set the markup.',
  },
  {
    id: 'developer',
    label: 'Teammate (developer)',
    principal: 'm82xy-3iaaa-aaaaa-qaadq-cai',
    isController: false,
    isAnonymous: false,
    description: 'A second person. Deploys under their own name and joins a team with an invite code.',
  },
  {
    id: 'attacker',
    label: 'Stranger',
    principal: 'z99zz-6yaaa-aaaaa-qaaeq-cai',
    isController: false,
    isAnonymous: false,
    description: 'Someone with no rights here. Use them to check that they are refused.',
  },
  {
    id: 'anonymous',
    label: 'Not signed in',
    principal: ANONYMOUS_PRINCIPAL,
    isController: false,
    isAnonymous: true,
    description: 'The anonymous identity. Every change and every private read is refused.',
  },
];

const HOURS_PER_DAY = 24;
const DAY_MS = HOURS_PER_DAY * 3_600_000;
const ACCOUNT_AGE_DAYS = 14;
const GRANTED_USD = 1_000;
const TRILLION = 1_000_000_000_000;
const SAMPLE_PROJECTS = [
  { presetId: 'saas-api', daysRunning: 9 },
  { presetId: 'h100-inference', daysRunning: 3 },
] as const;

export function createInitialProtocol28State(): Protocol28State {
  const now = Date.now();
  const createdAt = now - ACCOUNT_AGE_DAYS * DAY_MS;
  const [{ principal: owner }, { principal: teammate }] = DEMO_PERSONAS;
  const deployments = sampleDeployments(owner, now);
  const charges = deployments
    .flatMap((deployment) => dailyCharges(deployment, now))
    .sort((a, b) => b.timestamp - a.timestamp);
  const projects = [...new Set(deployments.map(({ project }) => project))];

  return {
    users: { [owner]: { id: owner, email: 'ops@acme.example', projects, createdAt } },
    organizations: { 'org-0': sampleTeam(owner, teammate, createdAt) },
    linkCodes: {},
    orgCounter: 1,
    instances: { 'compute-0': sampleInstance(owner, createdAt) },
    instanceCounter: 1,
    deployments: Object.fromEntries(deployments.map((deployment) => [deployment.id, deployment])),
    deploymentCounter: deployments.length,
    buckets: { 'app-config': sampleBucket(owner, createdAt) },
    tables: { feature_flags: sampleTable(owner, createdAt) },
    accounts: { [owner]: sampleAccount(owner, charges, createdAt) },
    authorizedChargers: ['compute-canister'],
    usageHistory: { [owner]: charges },
    markupBps: DEFAULT_MARKUP_PERCENT * 100,
    microUsdPerTrillionCycles: Number(usdToMicroUsd(USD_PER_TRILLION_CYCLES)),
  };
}

function sampleTeam(owner: string, teammate: string, createdAt: number): OrganizationRecord {
  return {
    id: 'org-0',
    name: 'Acme Cloud Ops',
    owner,
    members: [
      { principal: owner, role: 'owner' },
      { principal: teammate, role: 'developer' },
    ],
    createdAt,
  };
}

function sampleInstance(owner: string, createdAt: number): ComputeInstanceRecord {
  return {
    id: 'compute-0',
    owner,
    status: 'running',
    memoryBytes: 512 * 1024 * 1024,
    cyclesBalance: 4.5 * TRILLION,
    createdAt,
    updatedAt: createdAt,
  };
}

function sampleAccount(owner: string, charges: UsageLedgerRecord[], createdAt: number): BillingAccountRecord {
  const grantedMicroUsd = Number(usdToMicroUsd(GRANTED_USD));
  const spentMicroUsd = sum(charges, (charge) => charge.chargedMicroUsd);
  return {
    owner,
    balanceCycles: 12.4 * TRILLION,
    totalDepositedCycles: 15 * TRILLION,
    totalSpentCycles: 2.6 * TRILLION,
    creditsMicroUsd: grantedMicroUsd - spentMicroUsd,
    grantedMicroUsd,
    spentMicroUsd,
    cloudEquivalentMicroUsd: sum(charges, (charge) => charge.cloudEquivalentMicroUsd),
    createdAt,
  };
}

function sampleDeployments(owner: string, now: number): DeploymentRecord[] {
  return SAMPLE_PROJECTS.flatMap(({ presetId, daysRunning }) => {
    const yaml = manifestPresets(DEFAULT_CLOUD).find((preset) => preset.id === presetId)?.yaml ?? '';
    return quoteManifest(yaml, DEFAULT_MARKUP_PERCENT).map((quote) => ({ quote, startedAt: now - daysRunning * DAY_MS }));
  }).map(({ quote, startedAt }, index) => settleAuction(quote, `dep-${index}`, owner, startedAt, quote.likelyBidMicroUsd));
}

/** One charge for each full day a deployment has run, as the billing canister records them. */
function dailyCharges({ id, owner, project, service, ...deployment }: DeploymentRecord, now: number): UsageLedgerRecord[] {
  const days = Math.floor((now - deployment.createdAt) / DAY_MS);
  const chargedMicroUsd = (deployment.actualHourlyMicroUsd ?? 0) * HOURS_PER_DAY;
  return Array.from({ length: days }, (_, day) => {
    const timestamp = deployment.createdAt + (day + 1) * DAY_MS;
    return {
      idempotencyKey: `${id}:${new Date(timestamp).toISOString().slice(0, 10)}`,
      owner,
      service: `${project}/${service}`,
      cyclesCharged: 0,
      akashCostMicroUsd: Math.round(chargedMicroUsd / (1 + DEFAULT_MARKUP_PERCENT / 100)),
      chargedMicroUsd,
      cloudEquivalentMicroUsd: deployment.cloudHourlyMicroUsd * HOURS_PER_DAY,
      timestamp,
    };
  });
}

function sampleBucket(owner: string, createdAt: number): BucketRecord {
  const content = '{\n  "version": "1.2",\n  "regions": ["us-east", "eu-west"],\n  "maintenance": false\n}';
  const size = new TextEncoder().encode(content).byteLength;
  return {
    id: 'app-config',
    owner,
    isPublic: false,
    objectCount: 1,
    totalSize: size,
    createdAt,
    objects: {
      'routes.json': {
        key: 'routes.json',
        content,
        contentType: 'application/json',
        size,
        owner,
        createdAt,
        updatedAt: createdAt,
      },
    },
  };
}

function sampleTable(owner: string, createdAt: number): DbTableRecord {
  const flags: Array<[string, string]> = [['new-checkout', 'true'], ['dark-mode', 'false']];
  return {
    name: 'feature_flags',
    owner,
    recordCount: flags.length,
    nextCounter: flags.length,
    createdAt,
    records: Object.fromEntries(
      flags.map(([flag, enabled], index) => [
        `rec-${index}`,
        { id: `rec-${index}`, data: [['flag', flag], ['enabled', enabled]], createdAt, updatedAt: createdAt },
      ]),
    ),
  };
}

function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}
