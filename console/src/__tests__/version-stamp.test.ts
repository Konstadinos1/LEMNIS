// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, type Rollup } from 'vite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSourceVersion, versionStamp } from '../../versionStamp';

const COMMITTED_AT = '2026-12-25T07:00:00+01:00';
const SITE_ID = 'ryjl3-tyaaa-aaaaa-aaaba-cai';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';

let folder: string;

const write = (file: string, text: string) => {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
};
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: folder,
    encoding: 'utf8',
    env: { ...process.env, GIT_COMMITTER_DATE: COMMITTED_AT },
  }).trim();
const commitAll = () => {
  git('add', '--all');
  git('commit', '--quiet', '--message', 'test');
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lemnis-version-'));
  write('console/index.html', '<!doctype html><title>Test</title>');
  write('package-lock.json', '{}');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('which version a build is', () => {
  it('reads the commit and its date in UTC', () => {
    git('init', '--quiet');
    commitAll();
    expect(readSourceVersion(folder)).toEqual({
      commit: git('rev-parse', 'HEAD'),
      committedAt: '2026-12-25T06:00:00Z',
      hasLocalChanges: false,
      siteId: null,
    });
  });

  it('notices what is not in the public code', () => {
    git('init', '--quiet');
    commitAll();
    const hasLocalChanges = () => readSourceVersion(folder)?.hasLocalChanges;

    write('notes.txt', 'does not end up on the site');
    write('package-lock.json', '{ "rewritten": "by the installer of a build server" }');
    expect(hasLocalChanges()).toBe(false);

    write('console/public/extra.html', 'ends up on the site');
    expect(hasLocalChanges()).toBe(true);
    rmSync(join(folder, 'console/public'), { recursive: true });
    expect(hasLocalChanges()).toBe(false);

    write('console/index.html', 'changed');
    expect(hasLocalChanges()).toBe(true);
  });

  it('knows the address on the Internet Computer once it is committed', () => {
    git('init', '--quiet');
    commitAll();
    write('.icp/data/mappings/ic.ids.json', JSON.stringify({ website: SITE_ID }));
    expect(readSourceVersion(folder)?.siteId).toBeNull();
    commitAll();
    expect(readSourceVersion(folder)?.siteId).toBe(SITE_ID);
  });

  it('knows nothing about a ZIP download, not even inside another repository', () => {
    expect(readSourceVersion(folder)).toBeNull();
    git('init', '--quiet');
    commitAll();
    expect(readSourceVersion(join(folder, 'console'))).toBeNull();
  });
});

describe('the version in the page source', () => {
  const headOf = async (version: Parameters<typeof versionStamp>[0]) => {
    const { output } = (await build({
      root: join(folder, 'console'),
      configFile: false,
      logLevel: 'silent',
      plugins: [versionStamp(version)],
      build: { write: false },
    })) as Rollup.RollupOutput;
    const page = output.find(({ fileName }) => fileName === 'index.html') as Rollup.OutputAsset;
    return String(page.source);
  };

  it('names the commit, its date, the changes and the address', async () => {
    const page = await headOf({ commit: COMMIT, committedAt: '2026-12-25T06:00:00Z', hasLocalChanges: true, siteId: SITE_ID });
    expect(page).toContain(`<meta name="lemnis:commit" content="${COMMIT}">`);
    expect(page).toContain('<meta name="lemnis:committed-at" content="2026-12-25T06:00:00Z">');
    expect(page).toContain('<meta name="lemnis:local-changes" content="true">');
    expect(page).toContain(`<meta name="lemnis:site-id" content="${SITE_ID}">`);
  });

  it('leaves out what is not known or not true', async () => {
    const page = await headOf({ commit: COMMIT, committedAt: '2026-12-25T06:00:00Z', hasLocalChanges: false, siteId: null });
    expect(page).toContain('lemnis:commit"');
    expect(page).not.toMatch(/local-changes|site-id/);
    expect(await headOf(null)).not.toContain('lemnis:');
  });
});
