/**
 * The demo console's data, kept in this browser. It applies the main rules of the
 * five Protocol 28 canisters so their behaviour can be tried without an account.
 * The canisters themselves are tested in protocol-28/tests.
 */

import { type CloudId, MAX_MARKUP_PERCENT } from '@lemnis/sdk';
import { ANONYMOUS_PRINCIPAL, createInitialProtocol28State } from './sampleData';
import { type ServiceQuote, bidAboveLimit, quoteManifest, settleAuction } from './simulatedAuction';

export interface Persona {
  id: string;
  label: string;
  principal: string;
  isController: boolean;
  isAnonymous: boolean;
  description: string;
}

export type Role = 'owner' | 'developer' | 'viewer';
export type InstanceStatus = 'running' | 'stopped' | 'terminated';
export type DeploymentState = 'pending' | 'creating' | 'active' | 'updating' | 'closing' | 'closed' | 'failed';

export interface UserProfile {
  id: string;
  email: string | null;
  projects: string[];
  createdAt: number;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  owner: string;
  members: Array<{ principal: string; role: Role }>;
  createdAt: number;
}

export interface LinkCodeEntry {
  code: string;
  orgId: string;
  role: Role;
  createdBy: string;
  expiresAt: number;
}

export interface ComputeInstanceRecord {
  id: string;
  owner: string;
  status: InstanceStatus;
  memoryBytes: number;
  cyclesBalance: number;
  createdAt: number;
  updatedAt: number;
}

export interface DeploymentRecord {
  id: string;
  project: string;
  service: string;
  owner: string;
  target: 'akash' | 'icp';
  image: string;
  cpuMilli: number;
  memoryMiB: number;
  storageMiB: number;
  gpuCount: number;
  region: string;
  /** Where the service runs today. The canister stores only the price. */
  cloud: CloudId;
  cloudHourlyMicroUsd: number;
  maxHourlyMicroUsd: number;
  acceptSmallerSaving: boolean;
  actualHourlyMicroUsd: number | null;
  providerUri: string | null;
  providerName: string | null;
  state: DeploymentState;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StorageObjectRecord {
  key: string;
  content: string;
  contentType: string;
  size: number;
  owner: string;
  createdAt: number;
  updatedAt: number;
}

export interface BucketRecord {
  id: string;
  owner: string;
  isPublic: boolean;
  objectCount: number;
  totalSize: number;
  createdAt: number;
  objects: Record<string, StorageObjectRecord>;
}

export interface DbRecordEntry {
  id: string;
  data: Array<[string, string]>;
  createdAt: number;
  updatedAt: number;
}

export interface DbTableRecord {
  name: string;
  owner: string;
  recordCount: number;
  nextCounter: number;
  createdAt: number;
  records: Record<string, DbRecordEntry>;
}

export interface BillingAccountRecord {
  owner: string;
  balanceCycles: number;
  totalDepositedCycles: number;
  totalSpentCycles: number;
  creditsMicroUsd: number;
  grantedMicroUsd: number;
  spentMicroUsd: number;
  cloudEquivalentMicroUsd: number;
  createdAt: number;
}

export interface UsageLedgerRecord {
  idempotencyKey: string;
  owner: string;
  service: string;
  cyclesCharged: number;
  akashCostMicroUsd: number;
  chargedMicroUsd: number;
  cloudEquivalentMicroUsd: number;
  timestamp: number;
}

export interface Protocol28State {
  users: Record<string, UserProfile>;
  organizations: Record<string, OrganizationRecord>;
  linkCodes: Record<string, LinkCodeEntry>;
  orgCounter: number;
  instances: Record<string, ComputeInstanceRecord>;
  instanceCounter: number;
  deployments: Record<string, DeploymentRecord>;
  deploymentCounter: number;
  buckets: Record<string, BucketRecord>;
  tables: Record<string, DbTableRecord>;
  accounts: Record<string, BillingAccountRecord>;
  authorizedChargers: string[];
  usageHistory: Record<string, UsageLedgerRecord[]>;
  markupBps: number;
  microUsdPerTrillionCycles: number;
}

export type OpResult<T> = { ok: true; value: T } | { ok: false; error: string };

// A new number whenever the saved fields change, so older data is left alone.
const STORAGE_KEY = 'lemnis_protocol28_state_v3';
const BUCKET_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
const TABLE_NAME_RE = /^[a-z0-9_-]{3,63}$/;
const MIN_MEMORY_BYTES = 67_108_864;
const MAX_MEMORY_BYTES = 68_719_476_736;
const MAX_OBJECT_BYTES = 2_097_152;
const LINK_CODE_TTL_MS = 10 * 60 * 1_000;
const MAX_ACTIVE_LINK_CODES_PER_ORG = 20;
const MAX_DEPLOYMENTS_PER_OWNER = 50;

export function loadProtocol28State(): Protocol28State {
  const fresh = createInitialProtocol28State();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return hasShapeOf(saved, fresh) ? saved : fresh;
  } catch {
    return fresh;
  }
}

/** Damaged data, or data saved by another version, would crash the page. */
function hasShapeOf(saved: unknown, expected: Protocol28State): saved is Protocol28State {
  if (typeof saved !== 'object' || saved === null) return false;
  const candidate = saved as Record<string, unknown>;
  return Object.entries(expected).every(([key, value]) => {
    const found = candidate[key];
    return found !== null && typeof found === typeof value && Array.isArray(found) === Array.isArray(value);
  });
}

export function saveProtocol28State(state: Protocol28State): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors in private browsing mode
  }
}

export function resetProtocol28State(): Protocol28State {
  const fresh = createInitialProtocol28State();
  saveProtocol28State(fresh);
  return fresh;
}

// --- Canister operations ---

function isAnonymousCaller(persona: Persona): boolean {
  return persona.isAnonymous || persona.principal === ANONYMOUS_PRINCIPAL;
}

export function opRegisterUser(state: Protocol28State, caller: Persona): OpResult<{ state: Protocol28State; user: UserProfile }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const existing = state.users[caller.principal];
  if (existing) return { ok: true, value: { state, user: existing } };
  const user: UserProfile = { id: caller.principal, email: null, projects: [], createdAt: Date.now() };
  return { ok: true, value: { state: { ...state, users: { ...state.users, [caller.principal]: user } }, user } };
}

export function opCreateOrganization(
  state: Protocol28State,
  caller: Persona,
  name: string,
): OpResult<{ state: Protocol28State; org: OrganizationRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 64) return { ok: false, error: 'Organization name must be 2-64 characters' };
  const id = `org-${state.orgCounter}`;
  const org: OrganizationRecord = {
    id,
    name: trimmed,
    owner: caller.principal,
    members: [{ principal: caller.principal, role: 'owner' }],
    createdAt: Date.now(),
  };
  return {
    ok: true,
    value: {
      state: {
        ...state,
        orgCounter: state.orgCounter + 1,
        organizations: { ...state.organizations, [id]: org },
      },
      org,
    },
  };
}

export function opCreateLinkCode(
  state: Protocol28State,
  caller: Persona,
  orgId: string,
  role: Role,
): OpResult<{ state: Protocol28State; entry: LinkCodeEntry }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const org = state.organizations[orgId];
  if (!org) return { ok: false, error: 'Organization not found' };
  const isOwner = org.members.some((m) => m.principal === caller.principal && m.role === 'owner');
  if (!isOwner) return { ok: false, error: 'Not authorized' };
  const waiting = Object.values(state.linkCodes).filter((entry) => entry.expiresAt > Date.now());
  if (waiting.filter((entry) => entry.orgId === orgId).length >= MAX_ACTIVE_LINK_CODES_PER_ORG) {
    return { ok: false, error: 'Too many active link codes; wait for one to expire or be used' };
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const code = `lmn_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  const entry: LinkCodeEntry = {
    code,
    orgId,
    role,
    createdBy: caller.principal,
    expiresAt: Date.now() + LINK_CODE_TTL_MS,
  };
  const linkCodes = Object.fromEntries([...waiting, entry].map((item) => [item.code, item]));
  return { ok: true, value: { state: { ...state, linkCodes }, entry } };
}

export function opRedeemLinkCode(
  state: Protocol28State,
  caller: Persona,
  code: string,
): OpResult<{ state: Protocol28State; org: OrganizationRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const entry = state.linkCodes[code.trim()];
  if (!entry) return { ok: false, error: 'Invalid or expired link code' };
  const nextCodes = { ...state.linkCodes };
  delete nextCodes[code.trim()];
  if (Date.now() > entry.expiresAt) {
    return { ok: false, error: 'Invalid or expired link code' };
  }
  const org = state.organizations[entry.orgId];
  if (!org) return { ok: false, error: 'Organization not found' };
  const alreadyMember = org.members.some((m) => m.principal === caller.principal);
  const updatedOrg: OrganizationRecord = alreadyMember
    ? org
    : { ...org, members: [...org.members, { principal: caller.principal, role: entry.role }] };

  return {
    ok: true,
    value: {
      state: {
        ...state,
        linkCodes: nextCodes,
        organizations: { ...state.organizations, [org.id]: updatedOrg },
      },
      org: updatedOrg,
    },
  };
}

export function opCreateInstance(
  state: Protocol28State,
  caller: Persona,
  memoryBytes: number,
  attachedCycles: number,
): OpResult<{ state: Protocol28State; instance: ComputeInstanceRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (memoryBytes < MIN_MEMORY_BYTES || memoryBytes > MAX_MEMORY_BYTES) {
    return { ok: false, error: 'Memory must be between 64 MiB and 64 GiB' };
  }
  const id = `compute-${state.instanceCounter}`;
  const now = Date.now();
  const instance: ComputeInstanceRecord = {
    id,
    owner: caller.principal,
    status: 'running',
    memoryBytes,
    cyclesBalance: attachedCycles > 0 ? attachedCycles : 0, // an empty field is NaN
    createdAt: now,
    updatedAt: now,
  };
  return {
    ok: true,
    value: {
      state: {
        ...state,
        instanceCounter: state.instanceCounter + 1,
        instances: { ...state.instances, [id]: instance },
      },
      instance,
    },
  };
}

export function opMutateInstance(
  state: Protocol28State,
  caller: Persona,
  id: string,
  action: 'stop' | 'start' | 'terminate',
): OpResult<{ state: Protocol28State; instance: ComputeInstanceRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const inst = state.instances[id];
  if (!inst) return { ok: false, error: 'Instance not found' };
  if (inst.owner !== caller.principal) return { ok: false, error: 'Not authorized' };

  if (action === 'stop') {
    if (inst.status === 'stopped') return { ok: false, error: 'Instance is already stopped' };
    if (inst.status === 'terminated') return { ok: false, error: 'Cannot stop a terminated instance' };
  }
  if (action === 'start') {
    if (inst.status === 'running') return { ok: false, error: 'Instance is already running' };
    if (inst.status === 'terminated') return { ok: false, error: 'Cannot restart a terminated instance' };
  }
  if (action === 'terminate' && inst.status === 'terminated') {
    return { ok: false, error: 'Instance is already terminated' };
  }

  const nextStatus: InstanceStatus = action === 'stop' ? 'stopped' : action === 'start' ? 'running' : 'terminated';
  const updated: ComputeInstanceRecord = { ...inst, status: nextStatus, updatedAt: Date.now() };
  return {
    ok: true,
    value: { state: { ...state, instances: { ...state.instances, [id]: updated } }, instance: updated },
  };
}

/** Ask for every service in the manifest and settle each auction straight away. */
export function opDeployFromManifest(
  state: Protocol28State,
  caller: Persona,
  yamlText: string,
  everyBidTooHigh = false,
): OpResult<{ state: Protocol28State; created: DeploymentRecord[] }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  let quotes: ServiceQuote[];
  try {
    quotes = quoteManifest(yamlText, state.markupBps / 100);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const live = Object.values(state.deployments).filter(
    (dep) => dep.owner === caller.principal && dep.state !== 'closed' && dep.state !== 'failed',
  );
  if (live.length + quotes.length > MAX_DEPLOYMENTS_PER_OWNER) {
    return { ok: false, error: 'Active resource quota exceeded' };
  }

  const now = Date.now();
  const created = quotes.map((quote, index) => {
    const bid = everyBidTooHigh ? bidAboveLimit(quote) : quote.likelyBidMicroUsd;
    return settleAuction(quote, `dep-${state.deploymentCounter + index}`, caller.principal, now, bid);
  });
  return {
    ok: true,
    value: {
      state: {
        ...state,
        deploymentCounter: state.deploymentCounter + created.length,
        deployments: { ...state.deployments, ...Object.fromEntries(created.map((dep) => [dep.id, dep])) },
      },
      created,
    },
  };
}

export function opCloseDeployment(
  state: Protocol28State,
  caller: Persona,
  id: string,
): OpResult<{ state: Protocol28State; deployment: DeploymentRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const dep = state.deployments[id];
  if (!dep) return { ok: false, error: 'Deployment not found' };
  if (dep.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  if (dep.state === 'closed' || dep.state === 'failed') return { ok: false, error: 'Deployment is already finalized' };

  const updated: DeploymentRecord = { ...dep, state: 'closed', updatedAt: Date.now() };
  return {
    ok: true,
    value: { state: { ...state, deployments: { ...state.deployments, [id]: updated } }, deployment: updated },
  };
}

export function opCreateBucket(
  state: Protocol28State,
  caller: Persona,
  name: string,
): OpResult<{ state: Protocol28State; bucket: BucketRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (!BUCKET_SLUG_RE.test(name)) {
    return { ok: false, error: 'Bucket name must be 3-63 lowercase alphanumeric chars or hyphens (no "/")' };
  }
  if (state.buckets[name]) return { ok: false, error: 'Bucket already exists' };
  const bucket: BucketRecord = {
    id: name,
    owner: caller.principal,
    isPublic: false,
    objectCount: 0,
    totalSize: 0,
    createdAt: Date.now(),
    objects: {},
  };
  return {
    ok: true,
    value: { state: { ...state, buckets: { ...state.buckets, [name]: bucket } }, bucket },
  };
}

export function opToggleBucketVisibility(
  state: Protocol28State,
  caller: Persona,
  bucketId: string,
  isPublic: boolean,
): OpResult<{ state: Protocol28State; bucket: BucketRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const bucket = state.buckets[bucketId];
  if (!bucket) return { ok: false, error: 'Bucket not found' };
  if (bucket.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  const updated: BucketRecord = { ...bucket, isPublic };
  return { ok: true, value: { state: { ...state, buckets: { ...state.buckets, [bucketId]: updated } }, bucket: updated } };
}

export function opUploadObject(
  state: Protocol28State,
  caller: Persona,
  bucketId: string,
  key: string,
  content: string,
  contentType: string,
): OpResult<{ state: Protocol28State; object: StorageObjectRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (!key || key.length > 256 || key.startsWith('/') || key.includes('..')) {
    return { ok: false, error: 'Object key must be 1-256 chars without leading "/" or ".." segments' };
  }
  const bucket = state.buckets[bucketId];
  if (!bucket) return { ok: false, error: 'Bucket not found' };
  if (bucket.owner !== caller.principal) return { ok: false, error: 'Not authorized' };

  const size = new TextEncoder().encode(content).byteLength;
  if (size > MAX_OBJECT_BYTES) return { ok: false, error: 'Object exceeds 2 MiB maximum size' };

  const existing = bucket.objects[key];
  const now = Date.now();
  const obj: StorageObjectRecord = {
    key,
    content,
    contentType: contentType || 'text/plain',
    size,
    owner: caller.principal,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };
  const updatedBucket: BucketRecord = {
    ...bucket,
    objectCount: bucket.objectCount + (existing ? 0 : 1),
    totalSize: bucket.totalSize - (existing?.size ?? 0) + size,
    objects: { ...bucket.objects, [key]: obj },
  };
  return {
    ok: true,
    value: { state: { ...state, buckets: { ...state.buckets, [bucketId]: updatedBucket } }, object: obj },
  };
}

export function opDeleteObject(
  state: Protocol28State,
  caller: Persona,
  bucketId: string,
  key: string,
): OpResult<{ state: Protocol28State }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const bucket = state.buckets[bucketId];
  if (!bucket) return { ok: false, error: 'Bucket not found' };
  if (bucket.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  const obj = bucket.objects[key];
  if (!obj) return { ok: false, error: 'Object not found' };

  const nextObjects = { ...bucket.objects };
  delete nextObjects[key];
  const updatedBucket: BucketRecord = {
    ...bucket,
    objectCount: Math.max(0, bucket.objectCount - 1),
    totalSize: Math.max(0, bucket.totalSize - obj.size),
    objects: nextObjects,
  };
  return { ok: true, value: { state: { ...state, buckets: { ...state.buckets, [bucketId]: updatedBucket } } } };
}

export function opCreateTable(
  state: Protocol28State,
  caller: Persona,
  name: string,
): OpResult<{ state: Protocol28State; table: DbTableRecord }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (!TABLE_NAME_RE.test(name)) {
    return { ok: false, error: 'Table name must be 3-63 lowercase alphanumeric chars, "_" or "-"' };
  }
  if (state.tables[name]) return { ok: false, error: 'Table already exists' };
  const table: DbTableRecord = {
    name,
    owner: caller.principal,
    recordCount: 0,
    nextCounter: 0,
    createdAt: Date.now(),
    records: {},
  };
  return { ok: true, value: { state: { ...state, tables: { ...state.tables, [name]: table } }, table } };
}

export function opInsertRecord(
  state: Protocol28State,
  caller: Persona,
  tableName: string,
  data: Array<[string, string]>,
): OpResult<{ state: Protocol28State; record: DbRecordEntry }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const table = state.tables[tableName];
  if (!table) return { ok: false, error: 'Table not found' };
  if (table.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  if (data.length === 0) return { ok: false, error: 'At least one key-value pair is required' };

  const id = `rec-${table.nextCounter}`;
  const now = Date.now();
  const record: DbRecordEntry = { id, data, createdAt: now, updatedAt: now };
  const updated: DbTableRecord = {
    ...table,
    recordCount: table.recordCount + 1,
    nextCounter: table.nextCounter + 1,
    records: { ...table.records, [id]: record },
  };
  return { ok: true, value: { state: { ...state, tables: { ...state.tables, [tableName]: updated } }, record } };
}

export function opUpdateRecord(
  state: Protocol28State,
  caller: Persona,
  tableName: string,
  recordId: string,
  data: Array<[string, string]>,
): OpResult<{ state: Protocol28State; record: DbRecordEntry }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const table = state.tables[tableName];
  if (!table) return { ok: false, error: 'Table not found' };
  if (table.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  const existing = table.records[recordId];
  if (!existing) return { ok: false, error: 'Record not found' };

  const record: DbRecordEntry = { ...existing, data, updatedAt: Date.now() };
  const updated: DbTableRecord = { ...table, records: { ...table.records, [recordId]: record } };
  return { ok: true, value: { state: { ...state, tables: { ...state.tables, [tableName]: updated } }, record } };
}

export function opDeleteRecord(
  state: Protocol28State,
  caller: Persona,
  tableName: string,
  recordId: string,
): OpResult<{ state: Protocol28State }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  const table = state.tables[tableName];
  if (!table) return { ok: false, error: 'Table not found' };
  if (table.owner !== caller.principal) return { ok: false, error: 'Not authorized' };
  if (!table.records[recordId]) return { ok: false, error: 'Record not found' };

  const nextRecords = { ...table.records };
  delete nextRecords[recordId];
  const updated: DbTableRecord = {
    ...table,
    recordCount: Math.max(0, table.recordCount - 1),
    records: nextRecords,
  };
  return { ok: true, value: { state: { ...state, tables: { ...state.tables, [tableName]: updated } } } };
}

function newAccount(owner: string): BillingAccountRecord {
  return {
    owner,
    balanceCycles: 0,
    totalDepositedCycles: 0,
    totalSpentCycles: 0,
    creditsMicroUsd: 0,
    grantedMicroUsd: 0,
    spentMicroUsd: 0,
    cloudEquivalentMicroUsd: 0,
    createdAt: Date.now(),
  };
}

export function opGrantCredits(
  state: Protocol28State,
  caller: Persona,
  targetPrincipal: string,
  amountUsd: number,
): OpResult<{ state: Protocol28State; account: BillingAccountRecord }> {
  if (!caller.isController) return { ok: false, error: 'Unauthorized: only canister controllers can perform this action' };
  if (targetPrincipal === ANONYMOUS_PRINCIPAL) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return { ok: false, error: 'Amount must be greater than zero' };

  const micro = Math.round(amountUsd * 1_000_000);
  const existing = state.accounts[targetPrincipal] ?? newAccount(targetPrincipal);
  const account: BillingAccountRecord = {
    ...existing,
    creditsMicroUsd: existing.creditsMicroUsd + micro,
    grantedMicroUsd: existing.grantedMicroUsd + micro,
  };
  return { ok: true, value: { state: { ...state, accounts: { ...state.accounts, [targetPrincipal]: account } }, account } };
}

export function opChargeCycles(
  state: Protocol28State,
  caller: Persona,
  targetPrincipal: string,
  amountCycles: number,
): OpResult<{ state: Protocol28State }> {
  if (!state.authorizedChargers.includes(caller.principal)) {
    return { ok: false, error: 'Unauthorized: caller is not an authorized charger' };
  }
  if (amountCycles <= 0) return { ok: false, error: 'Amount must be greater than zero' };
  const acc = state.accounts[targetPrincipal];
  if (!acc) return { ok: false, error: 'Account not found' };
  if (acc.balanceCycles < amountCycles) return { ok: false, error: 'Insufficient balance' };

  const updated: BillingAccountRecord = {
    ...acc,
    balanceCycles: acc.balanceCycles - amountCycles,
    totalSpentCycles: acc.totalSpentCycles + amountCycles,
  };
  return { ok: true, value: { state: { ...state, accounts: { ...state.accounts, [targetPrincipal]: updated } } } };
}

export function opSetMarkupBps(
  state: Protocol28State,
  caller: Persona,
  nextBps: number,
): OpResult<{ state: Protocol28State }> {
  if (!caller.isController) return { ok: false, error: 'Unauthorized: only canister controllers can perform this action' };
  if (!(nextBps >= 0 && nextBps <= MAX_MARKUP_PERCENT * 100)) {
    return { ok: false, error: 'Markup cannot exceed 2500 bps (25%)' };
  }
  return { ok: true, value: { state: { ...state, markupBps: nextBps } } };
}

export function opDepositCycles(
  state: Protocol28State,
  caller: Persona,
  trillions: number,
): OpResult<{ state: Protocol28State }> {
  if (isAnonymousCaller(caller)) return { ok: false, error: 'Anonymous principal is not permitted' };
  if (!Number.isFinite(trillions) || trillions <= 0) return { ok: false, error: 'Deposit must be greater than zero' };
  const cycles = Math.round(trillions * 1_000_000_000_000);
  const existing = state.accounts[caller.principal] ?? newAccount(caller.principal);
  const updated: BillingAccountRecord = {
    ...existing,
    balanceCycles: existing.balanceCycles + cycles,
    totalDepositedCycles: existing.totalDepositedCycles + cycles,
  };
  return { ok: true, value: { state: { ...state, accounts: { ...state.accounts, [caller.principal]: updated } } } };
}
