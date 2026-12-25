# Website on the Internet Computer: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The LEMNIS website can be served by the Internet Computer, and anyone can check that it is our public code.

**Architecture:** The same Vite build goes to Vercel and to the official static-site program, described in `icp.yaml`. The build writes the commit into the page source. A "Check this site" page explains the comparison, and `npm run check:site` does it. The existing workflow tries every change on a throwaway network and publishes `main` with an upload-only key.

**Tech Stack:** Vite 6, React 19, vanilla CSS, Vitest, Node ≥ 22, `icp-cli` 1.11.0, recipe `@dfinity/static-site@v1.1.0`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-25-website-on-the-internet-computer-design.md`

## Global Constraints

- The published site must be rebuildable byte for byte from the public code.
- No wallet, no crypto, no sign-in, and nothing of the visitor's is stored.
- No secrets in the repository. The owner creates both keys. Nothing is deployed to the real network by us.
- The page never claims to have checked itself. Never "audited" or "guaranteed". Every number has a source and a date.
- Site copy is plain English. Say "program" or "site ID", not "canister".
- TypeScript strict, ESM, named constants on top, functions of at most 40 lines, comments that say why.
- The site is called `website` in `icp.yaml`. `https://<id>.icp.net` is its address. Never link a `raw` address.
- Existing tests stay green. Vercel keeps working without any change of its settings.

## Review Focus

1. **A visitor who blocks cookies** on the Internet Computer copy. The page must still recognise it from the address. (Task 2)
2. **A build without Git**, for example from a ZIP download. The build must succeed and the page must say that it does not know its version. (Tasks 1, 2)
3. **A check on Windows**, where Git rewrites line endings. The build must still be identical. (Task 1)
4. **A mistyped or unreachable address, or the wrong version, given to `check:site`.** One clear line and exit code 1, no stack trace. (Task 3)
5. **A typed address such as `/estimator`**, which does not exist because pages use `#/`. A readable page that leads back, on both homes. (Task 4)

## File Structure

```
.gitattributes                               # NEW: the same line endings on every computer
icp.yaml                                     # NEW: how the website gets onto the Internet Computer
dfx.json                                     # loses its `console` entry
.gitignore                                   # + .icp/cache/
package.json                                 # + "check:site"
console/versionStamp.ts                      # NEW: writes the commit into the page source
console/vite.config.ts                       # uses it, and builds 404.html
console/404.html                             # NEW: "page not found"
console/public/_headers                      # NEW: browser protections and caching
console/scripts/check-site.mjs               # NEW: compares a live site with your build
console/src/runtime/siteCopy.ts              # NEW: which version is this, and where does it run
console/src/components/website/CheckSite.tsx # NEW: the page
console/src/components/website/SiteFooter.tsx, console/src/App.tsx, console/src/routes.ts
console/src/__tests__/{version-stamp,check-site,check-page}.test.ts(x)   # NEW
.github/workflows/build.yml                  # + `website` (test network) and `publish` jobs
docs/WEBSITE.md                              # NEW: the owner's guide
README.md, CLAUDE.md, docs/{ARCHITECTURE,ROADMAP,SECURITY}.md
```

---

### Task 1: Every build says which version it is

**Files:** Create `console/versionStamp.ts`, `.gitattributes`; modify `console/vite.config.ts`, `console/tsconfig.json`; test `console/src/__tests__/version-stamp.test.ts` (node environment).

**Interfaces — Produces:**

```ts
export interface SourceVersion { commit: string; committedAt: string; hasLocalChanges: boolean; siteId: string | null }
export function readSourceVersion(folder: string): SourceVersion | null; // null without Git
export function versionStamp(version: SourceVersion | null): Plugin;     // adds the tags below to every HTML page
```

Tags: `lemnis:commit` (full hash), `lemnis:committed-at` (ISO, UTC), `lemnis:local-changes` (`true`, only when there are any), `lemnis:site-id` (only when the committed `.icp/data/mappings/ic.ids.json` names `website`).

- [ ] **Step 1: Write the failing tests**, on a throwaway Git repository made in the test:
  - `reads the commit and its date`: 40 hex characters and `2026-12-25T06:00:00Z`, `hasLocalChanges` false, `siteId` null.
  - `notices changes that are not in the public code`: edit `console/index.html`, then an untracked file in `console/`; both give `hasLocalChanges` true. An untracked file elsewhere does not.
  - `knows the site's address only once it is committed`: the mapping file on disk gives null; after a commit it gives `aaaaa-bbbbb-cai`.
  - `does not fail without Git`: an empty folder gives null, and `versionStamp(null)` adds no tags.
- [ ] **Step 2: Run them.** `npx vitest run version-stamp` in `console/`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `execFileSync('git', …)` with `stdio` ignoring stderr. Local changes: `git status --porcelain -- console lemniskit/sdk package.json package-lock.json`. The address comes from `git show HEAD:.icp/data/mappings/ic.ids.json`, so that a rebuild of the same commit is identical. `.gitattributes`: `* text=auto eol=lf`.
- [ ] **Step 4: Run them.** Expected: PASS. Build, and find the four tags' values in `console/dist/index.html`.
- [ ] **Step 5: Prove the build repeats.** Two fresh clones, one with `core.autocrlf=true` and Node 24, give `diff -r` without output.
- [ ] **Step 6: Commit** `feat: say in the page source which version of the code it is`.

### Task 2: "Check this site"

**Files:** Create `console/src/runtime/siteCopy.ts`, `console/src/components/website/CheckSite.tsx`; modify `routes.ts`, `App.tsx`, `SiteFooter.tsx`, `index.css`; test `console/src/__tests__/check-page.test.tsx`, `site.test.tsx`.

**Interfaces — Consumes:** the tags of Task 1. **Produces:** route `check` (`#/check`) and

```ts
export interface SiteCopy {
  version: { commit: string; committedAt: string; hasLocalChanges: boolean } | null;
  home: 'internet-computer' | 'test-network' | 'web-host';
  siteId: string | null;    // of this copy, when it runs on the Internet Computer
  onChainUrl: string | null; // of the Internet Computer copy, once it exists
}
export function readSiteCopy(): SiteCopy;
```

- [ ] **Step 1: Write the failing tests** for `readSiteCopy` and the page:
  - `abc-cai.icp.net` without cookies, and an own domain with the `ic_env` cookie, are `internet-computer` with that ID; `website.local.localhost` with the cookie is `test-network`; anything else is `web-host`.
  - The page shows the short commit linked to `https://github.com/Konstadinos1/LEMNIS/commit/<full hash>`, its date, and four copyable commands with the full hash and this address.
  - With local changes it warns that the comparison will find differences. Without a version it says so and shows no commands.
  - It links the public record `https://dashboard.internetcomputer.org/canister/<id>` only on the Internet Computer.
  - It never contains `/verified/i`, and says that a page cannot vouch for itself.
  - Every route, the demo console included, has a "Check this site" link. The footer says that the page came from the Internet Computer only when it did.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with the existing styles (`.steps`, `.code-block`, `.callout`, `.sheet`). `SiteFooter` is shown on every route.
- [ ] **Step 4: Run all of `console`'s tests.** Expected: PASS. Look at the page on a computer and a phone.
- [ ] **Step 5: Commit** `feat: add a "Check this site" page and link it from every page`.

### Task 3: One command compares a site with the code

**Files:** Create `console/scripts/check-site.mjs`; modify `package.json`; test `console/src/__tests__/check-site.test.ts` (node environment, a real local web server).

**Interfaces — Produces:** `npm run check:site -- <address>`, exit code 0 when every file is identical, otherwise 1. `export async function checkSite(address: string, folder: string): Promise<{ ok: boolean; lines: string[] }>`.

- [ ] **Step 1: Write the failing tests**
  - Identical files: `ok`, and a line with `All 4 files are identical`.
  - One changed byte, one missing file: not `ok`, and both are named, with `different` and `missing`.
  - `_headers` is not compared, because the site uses it but does not serve it.
  - Another version online: not `ok`, and a line with `git checkout <the site's commit>`.
  - A build with changes of one's own: a line that says differences are expected.
  - No build: `npm ci && npm run build`. No address, `not a url`, `ftp://x`, and a port nobody listens on: one readable line each, and no `at ` stack line.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with Node's own `fetch` and `sha256`; `index.html` is asked for as `/`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: compare a live copy of the site with your own build`.

### Task 4: The site on the Internet Computer

**Files:** Create `icp.yaml`, `console/public/_headers`, `console/404.html`; modify `console/vite.config.ts`, `dfx.json`, `.gitignore`; test `console/src/__tests__/site.test.tsx`.

- [ ] **Step 1: Write the failing test** `gives the browser rules the page can keep`: `_headers` has a `Content-Security-Policy` with `default-src 'none'`, `script-src 'self'`, `frame-ancestors 'none'` and no `unsafe`; `index.html` and `404.html` have no inline script or style; `404.html` links to `/`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.** `icp.yaml`: `name: website`, the recipe above, `build: [npm ci, npm run build]`, `dir: console/dist`. `_headers`: the policy, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, a year of caching for `/assets/*`, none for `*.html`.
- [ ] **Step 4: Try it on the private network**: `icp network start -d`, `icp deploy`, `npm run check:site -- http://website.local.localhost:8000`. Expected: all files identical. Open every page and expect no message in the browser's console. `/estimator` shows our own page.
- [ ] **Step 5: Try the keys**: a second release with an upload-only key works; a stranger's upload is refused; the upload-only key cannot replace the program, add an owner or delete the site.
- [ ] **Step 6: Commit** `feat: serve the website from the Internet Computer`.

### Task 5: Check every change, publish every merge

**Files:** Modify `.github/workflows/build.yml`.

- [ ] **Step 1: Add the job `website`** (every pull request): install `@icp-sdk/icp-cli@1.11.0`, start a test network, `icp deploy`, `npm run check:site`.
- [ ] **Step 2: Add the job `publish`** (push to `main`, after all other jobs): when `.icp/data/mappings/ic.ids.json` is missing, it says that the site is not online yet and ends well. When the ID exists but the secret `ICP_PUBLISH_KEY` does not, it fails and names the secret. Otherwise it builds, runs `icp sync website -e ic` with that key and then `check:site`.
- [ ] **Step 3: Run each shell step of both jobs here** against the private network, with and without the ID and the key.
- [ ] **Step 4: Commit** `ci: try the website on a test network and publish merges`. After the push, read the `website` job's log: it is the only run with the official downloads.

### Task 6: The owner's guide and the documents

**Files:** Create `docs/WEBSITE.md`; modify `README.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`.

- [ ] **Step 1: Write the guide**: what it costs, going live (install, owner key, backup, buy credit, deploy, commit the ID), automatic publishing (upload key, `authorize`, GitHub secret), keeping it online (status, top up), when a key is lost or leaked (`deauthorize`), and how a visitor compares fingerprints with the official `state-hash` tool.
- [ ] **Step 2: Run every command of the guide** on the private network, except buying credit.
- [ ] **Step 3: Update the other documents**, and replace sentences that become false on the day the website goes live ("nothing runs on the Internet Computer").
- [ ] **Step 4: Commit** `docs: how to put the website online and keep it there`.

### Task 7: Evidence

- [ ] All four test suites and the build, from a fresh clone.
- [ ] Screenshots from the private network, on a computer and a phone: every page, "Check this site" in its four states, the 404 page. Accessibility check with axe.
- [ ] A short video: visit, look around, check the site, a new release, a changed file being found.
- [ ] Review the captures, fix what is wrong, repeat.
- [ ] Push, update the pull request, read the checks.
