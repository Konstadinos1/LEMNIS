import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MARKUP_PERCENT,
  MAX_MARKUP_PERCENT,
  USD_PER_TRILLION_CYCLES,
  usdToMicroUsd,
} from '../../../lemniskit/sdk/src/pricing/catalog';
import type { TestCanister } from './ic-host';
import { ANONYMOUS_REJECTED, admin, alice, anonymous, bridge, compiledWasm, deploy, mallory, ok, refused } from './helpers';

const USD = 1_000_000n;

interface Account {
  balance: bigint;
  creditsMicroUsd: bigint;
  spentMicroUsd: bigint;
}
interface Usage {
  remainingCreditsMicroUsd: bigint;
  exhausted: boolean;
  duplicate: boolean;
}

let billing: TestCanister;
beforeEach(() => {
  billing = deploy('billing');
});

const account = (): Account | undefined => billing.call<[Account] | []>('getAccount', [], { caller: alice })[0];

describe('who may move money', () => {
  it('nobody can charge an account until an admin authorizes them', () => {
    billing.call('deposit', [], { caller: alice, cycles: 500n });
    expect(refused(billing, 'charge', [alice, 100n, 'compute'], mallory)).toMatch(/not an authorized charger/);
    expect(refused(billing, 'charge', [alice, 100n, 'compute'], admin)).toMatch(/not an authorized charger/);
    expect(account()?.balance).toBe(500n);
  });

  it('an authorized charger can charge, and loses the right when removed', () => {
    billing.call('deposit', [], { caller: alice, cycles: 500n });
    ok(billing, 'addAuthorizedCharger', [bridge], admin);
    ok(billing, 'charge', [alice, 100n, 'compute'], bridge);
    expect(account()?.balance).toBe(400n);
    ok(billing, 'removeAuthorizedCharger', [bridge], admin);
    expect(refused(billing, 'charge', [alice, 100n, 'compute'], bridge)).toMatch(/not an authorized charger/);
  });

  it('only an admin can grant credits, set the markup or authorize chargers', () => {
    for (const [method, args] of [
      ['grantCredits', [mallory, USD, 'free money']],
      ['setMarkupBps', [0n]],
      ['addAuthorizedCharger', [mallory]],
      ['setCyclePrice', [1n, 1n]],
    ] as const) {
      expect(refused(billing, method, [...args], mallory)).toMatch(/controllers/);
    }
  });

  it('the anonymous principal can neither hold an account nor become a charger', () => {
    expect(refused(billing, 'getOrCreateAccount', [], anonymous)).toBe(ANONYMOUS_REJECTED);
    expect(refused(billing, 'grantCredits', [anonymous, USD, ''], admin)).toBe(ANONYMOUS_REJECTED);
    expect(refused(billing, 'addAuthorizedCharger', [anonymous], admin)).toMatch(/anonymous/i);
  });

  it('credits a payment once, even when the admin sends it again', () => {
    ok(billing, 'grantCredits', [alice, 10n * USD, 'invoice 1'], admin);
    expect(refused(billing, 'grantCredits', [alice, 10n * USD, 'invoice 1'], admin)).toMatch(/already credited/);
    expect(account()?.creditsMicroUsd).toBe(10n * USD);
    ok(billing, 'grantCredits', [alice, 5n * USD, 'invoice 2'], admin);
    expect(account()?.creditsMicroUsd).toBe(15n * USD);
  });

  it('refuses credit that names no payment', () => {
    for (const reference of ['', 'x'.repeat(129)]) {
      expect(refused(billing, 'grantCredits', [alice, USD, reference], admin)).toMatch(/payment reference/i);
    }
    expect(account()).toBeUndefined();
  });

  it('a balance is visible to its owner and admins only', () => {
    billing.call('deposit', [], { caller: alice, cycles: 500n });
    expect(refused(billing, 'getBalance', [alice], mallory)).toBe('Not authorized');
    expect(ok(billing, 'getBalance', [alice], alice)).toBe(500n);
    expect(ok(billing, 'getBalance', [alice], admin)).toBe(500n);
  });
});

describe('metered usage', () => {
  beforeEach(() => {
    ok(billing, 'addAuthorizedCharger', [bridge], admin);
    ok(billing, 'grantCredits', [alice, 10n * USD, 'invoice 1'], admin);
  });

  it('adds the markup and tracks what the customer’s cloud would have charged', () => {
    const usage = ok<Usage>(billing, 'recordUsage', ['dep-0#1', alice, 'api', USD, 3n * USD], bridge);
    expect(usage).toEqual({ remainingCreditsMicroUsd: 8_800_000n, exhausted: false, duplicate: false });
    expect(ok(billing, 'getSavingsSummary', [], alice)).toMatchObject({
      spentMicroUsd: 1_200_000n,
      cloudEquivalentMicroUsd: 3n * USD,
      savedMicroUsd: 1_800_000n,
    });
  });

  it('charges a metering period once, however often the bridge retries it', () => {
    ok(billing, 'recordUsage', ['dep-0#1', alice, 'api', USD, 3n * USD], bridge);
    const retry = ok<Usage>(billing, 'recordUsage', ['dep-0#1', alice, 'api', USD, 3n * USD], bridge);
    expect(retry.duplicate).toBe(true);
    expect(account()?.spentMicroUsd).toBe(1_200_000n);
  });

  it('never takes credits below zero and reports that they ran out', () => {
    const usage = ok<Usage>(billing, 'recordUsage', ['dep-0#1', alice, 'api', 50n * USD, 100n * USD], bridge);
    expect(usage).toMatchObject({ remainingCreditsMicroUsd: 0n, exhausted: true });
    expect(account()).toMatchObject({ creditsMicroUsd: 0n, spentMicroUsd: 10n * USD });
  });

  it('caps the markup at 25%', () => {
    expect(ok(billing, 'setMarkupBps', [2_500n], admin)).toBe(2_500n);
    expect(refused(billing, 'setMarkupBps', [2_501n], admin)).toMatch(/2500 bps/);
  });

  it('starts with the prices the estimator shows customers', () => {
    expect(billing.call('getMarkupBps', [], { caller: alice })).toBe(BigInt(DEFAULT_MARKUP_PERCENT * 100));
    expect(MAX_MARKUP_PERCENT, 'the ceiling tested above').toBe(25);
    expect(billing.call('getCyclePrice', [], { caller: alice })).toMatchObject({
      microUsdPerTrillionCycles: usdToMicroUsd(USD_PER_TRILLION_CYCLES),
    });
  });
});

it('keeps balances, credits and replay protection across an upgrade', () => {
  billing.call('deposit', [], { caller: alice, cycles: 500n });
  ok(billing, 'addAuthorizedCharger', [bridge], admin);
  ok(billing, 'grantCredits', [alice, 10n * USD, 'invoice 1'], admin);
  ok(billing, 'recordUsage', ['dep-0#1', alice, 'api', USD, 3n * USD], bridge);

  billing.upgrade(compiledWasm('billing'));

  expect(account()).toMatchObject({ balance: 500n, creditsMicroUsd: 8_800_000n });
  expect(ok<Usage>(billing, 'recordUsage', ['dep-0#1', alice, 'api', USD, 3n * USD], bridge).duplicate).toBe(true);
  expect(refused(billing, 'grantCredits', [alice, 10n * USD, 'invoice 1'], admin)).toMatch(/already credited/);
});
