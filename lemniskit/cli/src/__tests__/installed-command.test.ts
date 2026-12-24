import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { bin, version } = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));

let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'lemniskit-'));
  // npm installs a command as a link without a file extension.
  symlinkSync(join(PACKAGE_ROOT, bin.lemniskit), join(folder, 'lemniskit'));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, [join(folder, 'lemniskit'), ...args], { cwd: folder, encoding: 'utf8' });

describe('the installed lemniskit command', () => {
  it('runs through the link npm creates', () => {
    expect(run('--version').stdout.trim()).toBe(version);
  });

  it('goes from an AWS server to an estimate and an Akash file', () => {
    expect(run('init', 'shop', '--aws', 'm7i.large').status).toBe(0);
    expect(run('estimate').stdout).toMatch(/TOTAL.*\$\d/);
    expect(run('sdl').stdout).toMatch(/^version: ['"]?2\.0/m);
  });

  it('fails loudly when it cannot do what was asked', () => {
    const { status, stderr } = run('estimate', '-f', 'missing.yaml');
    expect(status).toBe(1);
    expect(stderr).toMatch(/missing\.yaml/);
  });
});
