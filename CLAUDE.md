# CLAUDE.md — LEMNIS

Guidance for AI coding agents working in this repository. Checked against the code in December 2026.

---

## 1. Repository Architecture

LEMNIS is an npm workspace monorepo (`Node >= 22`, ESM, strict TypeScript) plus five Motoko canisters:

- **`protocol-28/{identity,compute,storage,database,billing}/main.mo`** — Five `persistent actor` Motoko canisters on `mo:base/OrderedMap` (zero compiler errors and zero warnings).
- **`protocol-28/tests/`** — Vitest suite that compiles each canister with `motoko@3.20.0`, compares its Candid interface with the SDK bindings, then loads the real WebAssembly (`ic-host.ts`) and calls it as owner, stranger, controller, bridge and anonymous, also across upgrades. Compiled canisters need Node 24; on Node 22 `npm test` fetches a pinned Node 24 for this suite only.
- **`lemniskit/sdk/` (`@lemnis/sdk`)** — `lemnis.yaml` parser, price catalog, savings estimator, Akash SDL v2.0 generator, and Protocol 28 Candid IDL bindings (`@icp-sdk/core`). `pricing/clouds.ts` holds everything that differs between AWS, Azure and Google Cloud. Their server prices are generated (`npm run prices:refresh -w @lemnis/sdk`; Azure's script needs a date and runs by itself); Akash prices are entered by hand in `pricing/catalog.ts` with their source and date. The CLI and the console import the compiled `dist`, so rebuild the SDK after changing it.
- **`lemniskit/cli/` (`@lemnis/lemniskit`)** — `init` (also from an AWS, Azure or Google Cloud server), `validate`, `estimate`, `sdl`, `status`, `deploy`. `deploy` shows the plan and exits with an error, because the bridge does not exist yet. `bin.ts` starts the program and `cli.ts` only defines it. The package is not on npm: run `npm run lemniskit -- <command>`.
- **`console/` (`@lemnis/console`)** — Vite + React + TypeScript + vanilla CSS, built to `console/dist`. Website, estimator, Protocol 28 explorer, whitepaper reader, and a demo console. The demo console runs on sample data in the browser and makes no canister calls. Vercel and the Internet Computer serve the same files; `icp.yaml` describes the second one. The build must stay the same on every computer, because `npm run check:site <address>` compares a live copy with a visitor's own build. `versionStamp.ts` writes the commit into the page source.
- **`docs/`** — Whitepaper v3.2 (`ARCHITECTURE.md`), `PRICING.md`, `SECURITY.md`, `GOVERNANCE.md`, `ROADMAP.md`, and `WEBSITE.md` (putting the website online and keeping it there).
- **Not built yet:** `akash-bridge`, sign-in, payments. The five canisters are not on the Internet Computer mainnet, and no container has run on Akash. The website is on the mainnet once `.icp/data/mappings/ic.ids.json` exists; only the owner puts it there.

---

## 2. Motoko Canister Conventions (`protocol-28/`)

All five canisters share these mandatory patterns:

1. **`persistent actor` + `mo:base/OrderedMap`** so state survives upgrades cleanly.
2. **All error strings, numeric limits, and `Map.Make` helpers MUST be `transient let`.** In a `persistent actor`, plain `let` bindings become stable and ignore edits on upgrade.
3. **Caller-aware read methods use `public shared query(msg) func ...`** (note syntax: `query` precedes `(msg)`). Queries CAN inspect `msg.caller` for authorization.
4. **Reject `Principal.isAnonymous(msg.caller)`** on every state mutation and private read.
5. **Fallible mutations return `Result.Result<T, Text>`** (`#ok` / `#err`) — never trap on expected errors.
6. **Structural tenant isolation:** `storage` and `database` use nested maps (`Map<BucketId, Map<Key, Obj>>` and `Map<TableName, Map<RecordId, Record>>`) — never flat string-prefix concatenation.
7. **Capability annotations:** Use `Cycles.accept<system>(Cycles.available())` to avoid `M0195` warnings, and annotate `Nat` subtractions explicitly to avoid `M0155` warnings.
8. **Confidentiality:** Never store plaintext customer secrets on-chain (ICP node providers can inspect canister memory).

---

## 3. Build, Test, and Run

```bash
# Install all workspaces
npm install

# Run all automated tests (canisters Wasm/Candid + SDK + CLI + Console)
npm test

# Build SDK, CLI, and Console (the website ends up in console/dist)
npm run build

# Run the website and demo console locally (http://localhost:5173)
npm run dev:console

# Run the CLI from the repository (after npm run build)
npm run lemniskit -- estimate -f lemnis.yaml

# Try the website on a private Internet Computer (npm install --global @icp-sdk/icp-cli)
icp network start --background && icp deploy && npm run check:site http://website.local.localhost:8000

# Type-check canisters with dfx (when dfx is installed)
for c in identity compute storage database billing; do dfx build --check "$c"; done
```

---

## 4. Engineering & Git Conventions

- TypeScript strict mode, ESM, named constants at top of file, functions concise (<= 40 lines), comments explain **why**.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`), one logical change per commit.
- Never push directly to `main` — open draft PRs on feature branches (`feat/...`, `fix/...`).
- Keep `README.md`, `CLAUDE.md`, and `docs/` synchronized whenever behavior or pricing changes. `published-prices.test.ts` compares the price tables and the "when to stay with your cloud" sentences in the documents with the estimator and prints what to copy.
- Pages may not contain inline scripts or styles, or load anything from another address: `console/public/_headers` makes browsers block it on the Internet Computer copy. Vercel does not read that file.
- Every public number needs a source and a date. Say "planned" about anything that does not exist yet, and never call the code audited or a saving guaranteed.
