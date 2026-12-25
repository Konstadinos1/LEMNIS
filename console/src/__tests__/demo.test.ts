import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_MARKUP_PERCENT, HOURS_PER_MONTH, estimateProjectSavings, parseLemnisYaml } from '@lemnis/sdk';
import { manifestPresets } from '../data/manifestPresets';
import {
  type Protocol28State,
  loadProtocol28State,
  opCloseDeployment,
  opCreateLinkCode,
  opDeployFromManifest,
  opRedeemLinkCode,
  opSetMarkupBps,
  saveProtocol28State,
} from '../runtime/protocol28Store';
import { runRuleChecks } from '../runtime/ruleChecks';
import { DEMO_PERSONAS, createInitialProtocol28State } from '../runtime/sampleData';

const [owner, , stranger] = DEMO_PERSONAS;

const deploy = (service: string, state = createInitialProtocol28State()) => {
  const result = opDeployFromManifest(state, owner, `project: demo-app\nservices:\n  web: { image: "nginx:1.27", ${service} }\n`);
  if (!result.ok) throw new Error(result.error);
  return result.value.created[0];
};

beforeEach(() => localStorage.clear());

describe('sample data', () => {
  const state = createInitialProtocol28State();
  const deployments = Object.values(state.deployments);

  it('cannot be mistaken for real providers or addresses', () => {
    for (const { providerUri, providerName } of deployments) {
      if (providerUri) expect(new URL(providerUri).hostname).toMatch(/\.example$/);
      expect(providerName).toMatch(/^Sample provider/);
    }
    expect(deployments.map(({ service, providerUri }) => [service, providerUri !== null])).toEqual([
      ['api', true],
      ['gateway', true],
      ['vllm', false], // only the gateway may reach it
    ]);
    for (const { email } of Object.values(state.users)) expect(email).toMatch(/\.example$/);
  });

  it("uses the estimator's prices", () => {
    for (const { project, service, cloudHourlyMicroUsd, actualHourlyMicroUsd } of deployments) {
      const preset = manifestPresets('aws').find(({ yaml }) => yaml.includes(`project: ${project}\n`));
      const { services } = estimateProjectSavings(parseLemnisYaml(preset?.yaml ?? '').manifest, DEFAULT_MARKUP_PERCENT);
      const line = services.find((candidate) => candidate.service === service);
      expect((cloudHourlyMicroUsd * HOURS_PER_MONTH) / 1e6).toBeCloseTo(line?.cloudMonthlyUsd ?? 0, 1);
      expect(((actualHourlyMicroUsd ?? 0) * HOURS_PER_MONTH) / 1e6).toBeCloseTo(line?.lemnisMonthlyUsd ?? 0, 1);
    }
  });

  it('adds up: credits granted are either spent or left, and each charge is cost plus markup', () => {
    const account = state.accounts[owner.principal];
    expect(account.creditsMicroUsd + account.spentMicroUsd).toBe(account.grantedMicroUsd);
    expect(account.spentMicroUsd).toBeLessThan(account.cloudEquivalentMicroUsd / 2 + 1);
    const charges = state.usageHistory[owner.principal];
    expect(charges.length).toBeGreaterThan(0);
    for (const charge of charges) {
      expect(charge.chargedMicroUsd / charge.akashCostMicroUsd).toBeCloseTo(1 + DEFAULT_MARKUP_PERCENT / 100, 4);
    }
  });
});

describe('saved demo state', () => {
  it('comes back after a reload', () => {
    const state: Protocol28State = { ...createInitialProtocol28State(), markupBps: 1_500 };
    saveProtocol28State(state);
    expect(loadProtocol28State()).toEqual(state);
  });

  it.each(['', '{', '{}', 'null', '[]', '{"accounts":{}}'])('is ignored when damaged: %j', (saved) => {
    localStorage.setItem('lemnis_protocol28_state_v3', saved);
    expect(Object.keys(loadProtocol28State().deployments)).toEqual(Object.keys(createInitialProtocol28State().deployments));
  });

  it('is ignored when the version before this one saved it, whose prices had other names', () => {
    const before = JSON.stringify(createInitialProtocol28State()).replaceAll('cloudHourly', 'awsHourly').replaceAll('cloudEquivalent', 'awsEquivalent');
    localStorage.setItem('lemnis_protocol28_state_v2', before);
    const { deployments, accounts } = loadProtocol28State();
    for (const { cloudHourlyMicroUsd } of Object.values(deployments)) expect(cloudHourlyMicroUsd).toBeGreaterThan(0);
    expect(accounts[owner.principal].cloudEquivalentMicroUsd).toBeGreaterThan(0);
  });
});

describe("the canisters' rules, as the demo applies them", () => {
  it('compares with the cloud the file names', () => {
    const onAzure = deploy('cpu: 2, memory: 8Gi, storage: 20Gi, today: { azure: D2as_v5 }');
    expect(onAzure).toMatchObject({ state: 'active', cloud: 'azure' });
    expect((onAzure.cloudHourlyMicroUsd * HOURS_PER_MONTH) / 1e6).toBeCloseTo(64.39, 1);
    expect(deploy('cpu: 2, memory: 8Gi')).toMatchObject({ cloud: 'aws' });
  });

  it('passes every rule check', () => {
    for (const check of runRuleChecks()) expect(check.passed, `${check.id}: ${check.detail}`).toBe(true);
  });

  it('runs a service when the estimated bid is below half the cloud price', () => {
    expect(deploy('cpu: 2, memory: 8Gi')).toMatchObject({ state: 'active', acceptSmallerSaving: false, lastError: null });
  });

  it('runs nothing when no bid is below the limit, unless the customer raises it', () => {
    const a100 = 'cpu: 8, memory: 32Gi, gpu: { model: a100, count: 1 }';
    const refused = deploy(a100);
    expect(refused).toMatchObject({ state: 'failed', actualHourlyMicroUsd: null, providerUri: null });
    expect(refused.lastError).toMatch(/No bid below your limit/);
    expect(deploy(`${a100}, max_monthly_price: 1500`)).toMatchObject({ state: 'active', acceptSmallerSaving: true });
  });

  it('closes a deployment once', () => {
    const first = opCloseDeployment(createInitialProtocol28State(), owner, 'dep-0');
    if (!first.ok) throw new Error(first.error);
    expect(opCloseDeployment(first.value.state, owner, 'dep-0').ok).toBe(false);
  });

  it('lets a link code be used once and keeps at most 20 waiting per organization', () => {
    let state = createInitialProtocol28State();
    let code = '';
    for (let i = 0; i < 20; i += 1) {
      const minted = opCreateLinkCode(state, owner, 'org-0', 'developer');
      if (!minted.ok) throw new Error(minted.error);
      ({ state } = minted.value);
      ({ code } = minted.value.entry);
    }
    expect(opCreateLinkCode(state, owner, 'org-0', 'developer')).toMatchObject({ ok: false, error: expect.stringMatching(/Too many active link codes/) });

    const redeemed = opRedeemLinkCode(state, stranger, code);
    if (!redeemed.ok) throw new Error(redeemed.error);
    expect(opRedeemLinkCode(redeemed.value.state, stranger, code).ok).toBe(false);
    expect(opCreateLinkCode(redeemed.value.state, owner, 'org-0', 'developer').ok).toBe(true);
  });

  it('keeps at most 50 live deployments per owner', () => {
    let state = createInitialProtocol28State();
    const deployOne = () => opDeployFromManifest(state, owner, 'project: demo-app\nservices:\n  web: { image: "nginx:1.27", cpu: 1, memory: 2Gi }\n');
    for (let live = Object.keys(state.deployments).length; live < 50; live += 1) {
      const result = deployOne();
      if (!result.ok) throw new Error(result.error);
      ({ state } = result.value);
    }
    expect(deployOne()).toEqual({ ok: false, error: 'Active resource quota exceeded' });
  });

  it('refuses a markup above 25%', () => {
    expect(opSetMarkupBps(createInitialProtocol28State(), owner, 2_501).ok).toBe(false);
    expect(opSetMarkupBps(createInitialProtocol28State(), owner, 2_500).ok).toBe(true);
  });

  it('explains a manifest it cannot read instead of throwing', () => {
    const result = opDeployFromManifest(createInitialProtocol28State(), owner, 'project: demo-app\nservices:\n  web: { image: "nginx:1.27", cpu: 1, memory: 2Gi, today: { aws: m5d.large } }\n');
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('m5d.large') });
  });
});
