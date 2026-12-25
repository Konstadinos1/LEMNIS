import { execFileSync } from 'node:child_process';
import type { HtmlTagDescriptor, Plugin } from 'vite';

/** What the site is built from. The lockfile is left out: the installers of build servers may rewrite it. */
const BUILD_SOURCES = ['console', 'lemniskit/sdk', 'package.json'];
/** Written when the owner puts the site online, and then committed. */
const SITE_IDS_FILE = '.icp/data/mappings/ic.ids.json';
const SITE_NAME = 'website';

export interface SourceVersion {
  commit: string;
  /** In UTC, for example 2026-12-25T06:00:00Z. */
  committedAt: string;
  /** True when the build contains something that is not in that commit. */
  hasLocalChanges: boolean;
  /** Where the site is on the Internet Computer. Null while it is not online there. */
  siteId: string | null;
}

/** Null when nobody can know, for example after a ZIP download. A build never fails because of that. */
export function readSourceVersion(repositoryRoot: string): SourceVersion | null {
  const git = (...args: string[]) => {
    try {
      return execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return null;
    }
  };

  const head = git('rev-list', '--max-count=1', '--format=%H%n%ct', 'HEAD');
  const isInsideAnotherRepository = git('rev-parse', '--show-prefix') !== '';
  if (!head || isInsideAnotherRepository) return null;

  const [, commit, seconds] = head.split('\n');
  // From the commit, not from the disk, so that everyone who builds this commit gets the same page.
  const siteIds = git('show', `HEAD:${SITE_IDS_FILE}`);
  return {
    commit,
    committedAt: new Date(Number(seconds) * 1000).toISOString().replace('.000Z', 'Z'),
    hasLocalChanges: git('status', '--porcelain', '--untracked-files=normal', '--', ...BUILD_SOURCES) !== '',
    siteId: siteIds ? (JSON.parse(siteIds)[SITE_NAME] ?? null) : null,
  };
}

/** Writes the version into the source of every page, where the site itself and check-site.mjs read it. */
export function versionStamp(version: SourceVersion | null): Plugin {
  const facts = {
    'lemnis:commit': version?.commit,
    'lemnis:committed-at': version?.committedAt,
    'lemnis:local-changes': version?.hasLocalChanges ? 'true' : undefined,
    'lemnis:site-id': version?.siteId,
  };
  const tags: HtmlTagDescriptor[] = Object.entries(facts)
    .filter(([, content]) => content)
    .map(([name, content]) => ({ tag: 'meta', attrs: { name, content: content! }, injectTo: 'head' }));
  return { name: 'lemnis-version-stamp', transformIndexHtml: () => tags };
}
