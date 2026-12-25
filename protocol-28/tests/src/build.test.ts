import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, inject, it } from 'vitest';
import { CANISTERS } from './canisters';
import { deploy } from './helpers';

describe.each(CANISTERS)('%s canister build', (name) => {
  it('compiles without errors or warnings', () => {
    const { diagnostics } = JSON.parse(readFileSync(join(inject('compiledDir'), `${name}.json`), 'utf8'));
    expect(diagnostics).toEqual([]);
  });

  it('exports exactly the methods the SDK bindings describe', () => {
    const canister = deploy(name);
    expect(canister.boundMethods()).toEqual(canister.exportedMethods());
  });

  it('declares actor-level constants as transient, so an upgrade can change them', () => {
    const source = readFileSync(fileURLToPath(new URL(`../../${name}/main.mo`, import.meta.url)), 'utf8');
    expect(source.match(/^ {4}let .*$/gm)).toBeNull();
  });
});
