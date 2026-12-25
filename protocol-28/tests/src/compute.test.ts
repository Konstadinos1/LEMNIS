import type { Principal } from '@icp-sdk/core/principal';
import { beforeEach, describe, expect, it } from 'vitest';
import { SERVICE_LIMITS } from '../../../lemniskit/sdk/src/schema/manifest';
import type { TestCanister } from './ic-host';
import { ANONYMOUS_REJECTED, admin, alice, anonymous, bridge, compiledWasm, deploy, mallory, ok, refused } from './helpers';

const CLOUD_HOURLY = 100_000n;
const HALF_OF_CLOUD = CLOUD_HOURLY / 2n;
const MIB = 1_048_576n;

type State = 'pending' | 'creating' | 'active' | 'updating' | 'closing' | 'closed' | 'failed';
interface Deployment {
  id: string;
  state: Partial<Record<State, null>>;
  actualHourlyMicroUsd: [] | [bigint];
  dseq: [] | [string];
}

let compute: TestCanister;
beforeEach(() => {
  compute = deploy('compute');
  ok(compute, 'setBridgePrincipal', [bridge], admin);
});

const request = (overrides: Record<string, unknown> = {}) => ({
  project: 'shop-api',
  target: { akash: null },
  image: 'ghcr.io/acme/api:1.4.2',
  cpuMilli: 2_000n,
  memoryMiB: 8_192n,
  storageMiB: 20_480n,
  gpuCount: 0n,
  region: ['us'],
  cloudHourlyMicroUsd: CLOUD_HOURLY,
  maxHourlyMicroUsd: HALF_OF_CLOUD,
  acceptSmallerSaving: false,
  ...overrides,
});

const create = (overrides: Record<string, unknown> = {}, caller: Principal = alice): Deployment =>
  ok(compute, 'requestDeployment', [request(overrides)], caller);

const move = (id: string, state: State, lease: { dseq?: string; rate?: bigint } = {}): unknown[] => [
  id,
  { [state]: null },
  lease.dseq === undefined ? [] : [lease.dseq],
  [],
  lease.rate === undefined ? [] : [lease.rate],
  [],
];
const stateOf = (deployment: Deployment): string => Object.keys(deployment.state)[0];
const read = (id: string): Deployment => ok(compute, 'getDeployment', [id], alice);

function activate(id: string): void {
  ok(compute, 'transitionDeployment', move(id, 'creating', { dseq: '19402' }), bridge);
  ok(compute, 'transitionDeployment', move(id, 'active', { rate: 40_000n }), bridge);
}

describe('the 50% savings promise', () => {
  it('refuses a price limit above half the cloud price', () => {
    const reason = refused(compute, 'requestDeployment', [request({ maxHourlyMicroUsd: HALF_OF_CLOUD + 1n })], alice);
    expect(reason).toMatch(/above half the cloud price/);
  });

  it('allows a higher limit only when the customer accepts a smaller saving', () => {
    const deployment = create({ maxHourlyMicroUsd: 80_000n, acceptSmallerSaving: true });
    expect(stateOf(deployment)).toBe('pending');
  });

  it('refuses an Akash deployment with no cloud price to compare against', () => {
    expect(refused(compute, 'requestDeployment', [request({ cloudHourlyMicroUsd: 0n })], alice)).toMatch(/needs the cloud price it is compared against/);
  });

  it('refuses a lease that costs more than the limit', () => {
    const { id } = create();
    ok(compute, 'transitionDeployment', move(id, 'creating'), bridge);
    const lease = move(id, 'active', { rate: HALF_OF_CLOUD + 1n });
    expect(refused(compute, 'transitionDeployment', lease, bridge)).toMatch(/exceeds deployment bid cap/);
    expect(stateOf(read(id))).toBe('creating');
  });

  it('refuses to activate a lease whose price is unknown', () => {
    const { id } = create();
    ok(compute, 'transitionDeployment', move(id, 'creating'), bridge);
    expect(refused(compute, 'transitionDeployment', move(id, 'active'), bridge)).toMatch(/hourly price/);
    expect(refused(compute, 'transitionDeployment', move(id, 'active', { rate: 0n }), bridge)).toMatch(/hourly price/);
  });
});

describe('deployment lifecycle', () => {
  it('follows pending, creating, active, closing, closed', () => {
    const { id } = create();
    activate(id);
    expect(read(id)).toMatchObject({ actualHourlyMicroUsd: [40_000n], dseq: ['19402'] });
    expect(stateOf(ok(compute, 'requestCloseDeployment', [id], alice))).toBe('closing');
    ok(compute, 'transitionDeployment', move(id, 'closed'), bridge);
    expect(stateOf(read(id))).toBe('closed');
  });

  it('never brings a closed deployment back, so nobody is billed after closing', () => {
    const { id } = create();
    ok(compute, 'requestCloseDeployment', [id], alice); // closed while the bridge was still working on it
    for (const state of ['creating', 'active', 'closing', 'failed'] as const) {
      expect(refused(compute, 'transitionDeployment', move(id, state, { rate: 40_000n }), bridge)).toMatch(/cannot move from closed/i);
    }
    expect(stateOf(read(id))).toBe('closed');
  });

  it('never reactivates a deployment the customer asked to close', () => {
    const { id } = create();
    activate(id);
    ok(compute, 'requestCloseDeployment', [id], alice);
    expect(refused(compute, 'transitionDeployment', move(id, 'active', { rate: 40_000n }), bridge)).toMatch(/cannot move from closing/i);
  });

  it('refuses to skip the creating step', () => {
    const { id } = create();
    expect(refused(compute, 'transitionDeployment', move(id, 'active', { rate: 40_000n }), bridge)).toMatch(/cannot move from pending/i);
  });

  it('lets the bridge record details without changing state, and update in place', () => {
    const { id } = create();
    ok(compute, 'transitionDeployment', move(id, 'creating'), bridge);
    ok(compute, 'transitionDeployment', move(id, 'creating', { dseq: '777' }), bridge);
    expect(read(id).dseq).toEqual(['777']);
    ok(compute, 'transitionDeployment', move(id, 'active', { rate: 40_000n }), bridge);
    ok(compute, 'transitionDeployment', move(id, 'updating'), bridge);
    ok(compute, 'transitionDeployment', move(id, 'active'), bridge); // keeps the price it already had
    expect(read(id).actualHourlyMicroUsd).toEqual([40_000n]);
  });
});

describe('who may do what', () => {
  it('only the bridge or an admin can move a deployment through its lifecycle', () => {
    const { id } = create();
    expect(refused(compute, 'transitionDeployment', move(id, 'creating'), alice)).toBe('Not authorized');
    expect(refused(compute, 'transitionDeployment', move(id, 'creating'), mallory)).toBe('Not authorized');
  });

  it("strangers can neither see nor close someone else's deployment", () => {
    const { id } = create();
    expect(refused(compute, 'getDeployment', [id], mallory)).toBe('Not authorized');
    expect(refused(compute, 'requestCloseDeployment', [id], mallory)).toBe('Not authorized');
    expect(compute.call('listDeployments', [], { caller: mallory })).toEqual([]);
  });

  it('rejects the anonymous principal everywhere', () => {
    expect(refused(compute, 'requestDeployment', [request()], anonymous)).toBe(ANONYMOUS_REJECTED);
    expect(refused(compute, 'createInstance', [512n * MIB], anonymous)).toBe(ANONYMOUS_REJECTED);
    expect(refused(compute, 'setBridgePrincipal', [anonymous], admin)).toBe(ANONYMOUS_REJECTED);
    expect(refused(compute, 'setBridgePrincipal', [mallory], mallory)).toMatch(/controller/);
  });
});

describe('limits', () => {
  it.each([
    ['CPU', { cpuMilli: 64_001n }],
    ['Memory', { memoryMiB: 64n }],
    ['Storage', { storageMiB: 2_097_153n }],
    ['GPU', { gpuCount: 9n }],
    ['Region', { region: ['x'.repeat(33)] }],
  ])('refuses an out-of-range %s', (field, overrides) => {
    expect(refused(compute, 'requestDeployment', [request(overrides)], alice)).toMatch(new RegExp(field));
  });

  it('are the ones lemnis.yaml is checked against, so a valid file is never refused here', () => {
    const { minCpu, maxCpu, minMemoryMiB, maxMemoryMiB, maxStorageMiB, maxGpus } = SERVICE_LIMITS;
    const ranges = [
      ['cpuMilli', minCpu * 1_000, maxCpu * 1_000],
      ['memoryMiB', minMemoryMiB, maxMemoryMiB],
      ['storageMiB', 0, maxStorageMiB],
      ['gpuCount', 0, maxGpus],
    ] as const;
    for (const [field, min, max] of ranges) {
      create({ [field]: BigInt(min) });
      create({ [field]: BigInt(max) });
      refused(compute, 'requestDeployment', [request({ [field]: BigInt(max) + 1n })], alice);
      if (min > 0) refused(compute, 'requestDeployment', [request({ [field]: BigInt(min) - 1n })], alice);
    }
  });

  it('keeps a bounded history per customer and never drops a live deployment', () => {
    const live = create();
    for (let i = 0; i < 130; i += 1) {
      const { id } = create();
      ok(compute, 'requestCloseDeployment', [id], alice);
    }
    const kept = compute.call<Deployment[]>('listDeployments', [], { caller: alice });
    expect(kept.length).toBeLessThanOrEqual(101);
    expect(kept.map((d) => d.id)).toContain(live.id);
    expect(kept.map((d) => d.id)).toContain('dep-130'); // the newest is kept, the oldest go
    expect(kept.map((d) => d.id)).not.toContain('dep-1');
  });
});

describe('ICP instances', () => {
  it('counts only the cycles attached to the call and refunds a refused one', () => {
    const instance = ok<{ id: string; cyclesBalance: bigint }>(compute, 'createInstance', [512n * MIB], alice, { cycles: 7_000n });
    expect(instance.cyclesBalance).toBe(7_000n);
    compute.call('createInstance', [1n], { caller: alice, cycles: 7_000n });
    expect(compute.lastCyclesAccepted).toBe(0n);
  });

  it('cannot be restarted once terminated, or touched by a stranger', () => {
    const { id } = ok<{ id: string }>(compute, 'createInstance', [512n * MIB], alice);
    expect(refused(compute, 'stopInstance', [id], mallory)).toBe('Not authorized');
    ok(compute, 'stopInstance', [id], alice);
    ok(compute, 'startInstance', [id], alice);
    ok(compute, 'terminateInstance', [id], alice);
    expect(refused(compute, 'startInstance', [id], alice)).toMatch(/terminated/);
  });

  it('keeps a bounded history of terminated instances', () => {
    for (let i = 0; i < 130; i += 1) {
      const { id } = ok<{ id: string }>(compute, 'createInstance', [512n * MIB], alice);
      ok(compute, 'terminateInstance', [id], alice);
    }
    expect(compute.call<unknown[]>('listInstances', [], { caller: alice }).length).toBeLessThanOrEqual(100);
  });
});

it('keeps deployments and the bridge principal across an upgrade', () => {
  const { id } = create();
  activate(id);
  compute.upgrade(compiledWasm('compute'));
  expect(stateOf(read(id))).toBe('active');
  ok(compute, 'transitionDeployment', move(id, 'closing'), bridge);
  expect(create().id).toBe('dep-1'); // the counter survived, so ids stay unique
});
