import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Principal } from '@icp-sdk/core/principal';
import { expect, inject } from 'vitest';
import { type CanisterName, IDL_FACTORIES } from './canisters';
import { type CallOptions, TestCanister } from './ic-host';

const testPrincipal = (id: number): Principal => Principal.fromUint8Array(Uint8Array.of(id, 1, 2, 3, 4, 5, 6, 7, 8, 9));

/** Who is calling. `admin` is the canister's controller; the others are ordinary principals. */
export const admin = testPrincipal(1);
export const alice = testPrincipal(2);
export const mallory = testPrincipal(3);
export const bridge = testPrincipal(4);
export const anonymous = Principal.anonymous();

export const ANONYMOUS_REJECTED = 'Anonymous principal is not permitted';

export type Result<T> = { ok: T } | { err: string };

export function compiledWasm(name: CanisterName): Uint8Array {
  return new Uint8Array(readFileSync(join(inject('compiledDir'), `${name}.wasm`)));
}

export function deploy(name: CanisterName): TestCanister {
  return new TestCanister(compiledWasm(name), IDL_FACTORIES[name], [admin]);
}

/** Call a method that must succeed and return its `ok` value. */
export function ok<T>(canister: TestCanister, method: string, args: unknown[], caller: Principal, options: Partial<CallOptions> = {}): T {
  const result = canister.call<Result<T>>(method, args, { caller, ...options });
  if (!('ok' in result)) throw new Error(`${method} was refused: ${result.err}`);
  return result.ok;
}

/** Call a method that must be refused and return the reason. */
export function refused(canister: TestCanister, method: string, args: unknown[], caller: Principal): string {
  const result = canister.call<Result<unknown>>(method, args, { caller });
  expect(result, `${method} should have been refused`).toHaveProperty('err');
  return (result as { err: string }).err;
}
