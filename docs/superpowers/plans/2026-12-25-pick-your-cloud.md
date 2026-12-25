# Pick Your Cloud: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A visitor on AWS, Azure or Google Cloud sees what their own server costs there and what LEMNIS would cost.

**Architecture:** Each cloud is one entry in a table, `CLOUDS`: servers, disk, traffic, GPUs, with prices from a generated file. The estimator, the file format, the command line and the website read that table and never name a cloud themselves. Azure and Google are then only data.

**Tech Stack:** TypeScript (strict, ESM), Zod 4, js-yaml, Vitest, React 19, vanilla CSS, Motoko, Node ≥ 22.

**Spec:** `docs/superpowers/specs/2026-12-25-pick-your-cloud-design.md`

## Global Constraints

- The same rule for every cloud: the cheapest steady x86 server that fits, up to 64 vCPU, with disk and traffic. Regions `us-east-1`, East US and `us-central1`.
- AWS results do not change: 64.38 / 28.61 / 24.00 for the web API, 5,030.40 / 2,177.68 / 2,488.44 for one H100.
- Savings are rounded down. A server without a price is refused, never guessed.
- Every number has a source and a date. "Planned" for what does not exist. Never "audited" or "guaranteed".
- Names people read: "AWS", "Azure", "Google Cloud". "On demand" at AWS and Google, "pay as you go" at Azure. "3-year plan".
- The headline is "Move your containers. Cut your cloud bill in half."
- Site copy is plain English. No inline scripts or styles, nothing loaded from another address.
- TypeScript strict, named constants on top, functions of at most 40 lines, comments that say why.
- Every commit leaves all four test suites green.

## Review Focus

1. **A name as the portal or the bill shows it**: `Standard D2as v5`, `Standard_D2as_v5`, `E2-STANDARD-2`. Found, and never called wrong while it is being typed. (Tasks 3, 7)
2. **A server from another cloud**, such as `m7i.large` with Azure chosen. The message says whose server it is. (Tasks 3, 4, 7)
3. **A server or GPU without a 3-year price.** No bar, no `NaN`, no "$0.00", and a sentence that says so. (Tasks 5, 7)
4. **One file with services on two clouds.** Free traffic, discounts and names are counted per cloud. (Task 5)
5. **A visitor who used the demo console before this change.** Their saved data has the old names and must not break the page. (Task 6)

## File Structure

```
lemniskit/sdk/scripts/shared.mjs                      # NEW: writing price files, and the second opinion
lemniskit/sdk/scripts/refresh-{aws,azure,google}-prices.mjs
lemniskit/sdk/src/pricing/{azure,google}-prices.generated.ts   # NEW
lemniskit/sdk/src/pricing/clouds.ts                   # NEW: the table of clouds
lemniskit/sdk/src/pricing/servers.ts                  # NEW, replaces aws-instances.ts: find, suggest, cheapest fit
lemniskit/sdk/src/pricing/catalog.ts                  # keeps Akash, ICP and shared constants
lemniskit/sdk/src/schema/manifest.ts, src/schema/starter.ts    # today and from_* per cloud; the starter file moves out
lemniskit/sdk/src/estimator/{estimator,prices,notes,reference}.ts
lemniskit/sdk/src/sdl/generator.ts, src/canisters/idl.ts
lemniskit/cli/src/{cli,formatters}.ts
protocol-28/{compute,billing}/main.mo, protocol-28/tests/src/{compute,billing}.test.ts
console/src/components/website/{CloudServerField,SavingsCalculator,SavingsSummary,EstimateTable,EstimatorStudio,ReferencePriceTable,LandingPage}.tsx
console/src/components/console/*, console/src/runtime/*, console/src/data/*, console/index.html
README.md, CLAUDE.md, docs/{PRICING,ARCHITECTURE,ROADMAP,SECURITY}.md
```

---

### Task 1: Google's prices

**Files:** Create `scripts/shared.mjs`, `scripts/refresh-google-prices.mjs`, `src/pricing/google-prices.generated.ts`; modify `scripts/refresh-aws-prices.mjs`, `package.json`; test `src/__tests__/price-lists.test.ts`.

**Interfaces — Produces:**
- `GOOGLE_PRICES_PUBLISHED: string`
- `GOOGLE_SERVER_ROWS: ReadonlyArray<readonly [id: string, vcpu: number, memoryGiB: number, hourlyUsd: number, threeYearHourlyUsd: number | null]>`. Hourly prices are the price of a full month divided by 730, because Google lowers some by itself.
- `GOOGLE_PRICES: { diskGibMonth, premiumEgressTiers: {upToGiB, perGiB}[], gpus: Record<'h100' | 'a100', { instance, gpus, machineHourly, threeYearMachineHourly }> }`
- `shared.mjs`: `assertComplete(value, path?)`, `asTypeScript(value)`, `secondOpinion(cloud, rows)`

- [ ] **Step 1: Failing test.** More than 150 rows; no name with `lssd`, `metal` or a GPU series; at most 64 vCPU; every price above 0 and every 3-year price below the monthly one. `e2-standard-2` is 2 vCPU, 8 GiB, 48.92 a month and 22.01 on a 3-year plan. `e2-medium` shows 2 vCPU. `t2a-standard-2` has no 3-year price. H100: `a3-highgpu-8g`, 8 GPUs, 88.49 an hour. A100: `a2-ultragpu-1g`, no 3-year price. Disk 0.10.
- [ ] **Step 2: Run it.** `npx vitest run src/__tests__/price-lists.test.ts` → FAIL, the module does not exist.
- [ ] **Step 3: The script.** Source: `https://raw.githubusercontent.com/Cyclenerd/google-cloud-pricing-cost-calculator/master/pricing.yml`. Series `e2 n1 n2 n2d n4 n4a n4d t2a t2d c2 c2d c3 c3d c4 c4a c4d` and the two old shared ones. The shared-core types show 1 or 2 vCPU to the operating system; the list counts fractions. `secondOpinion` compares with SkyPilot's public catalog and prints every price that differs by more than 0.5%.
- [ ] **Step 4: Run the script, then the test** → PASS. The AWS script uses `shared.mjs` too and writes the same file as before.
- [ ] **Step 5: Commit** `feat: bring in Google Cloud's prices, with a script that refreshes them`

### Task 2: Azure's prices

**Files:** Create `scripts/refresh-azure-prices.mjs`, `src/pricing/azure-prices.generated.ts`; modify `package.json` (`prices:refresh` runs all three); extend the test of Task 1.

**Interfaces — Produces:** `AZURE_PRICES_PUBLISHED`, `AZURE_SERVER_ROWS` (same shape), `AZURE_PRICES: { diskGibMonth, egressTiers, defaultEgressTiers, gpus }`. Tiers are cumulative and start with the free one.

- [ ] **Step 1: Failing test.** More than 150 rows; no Windows, Spot, GPU or built-in data disk (`d` in the features). `D2as_v5` is 2 vCPU, 8 GiB, 0.086 an hour with a cheaper 3-year price. H100 `NC40ads_H100_v5` at 6.98 and A100 `NC24ads_A100_v4` at 3.673, one GPU each.
- [ ] **Step 2: Run it** → FAIL.
- [ ] **Step 3: The script.** Prices from `https://prices.azure.com/api/retail/prices` (East US, Linux, pay as you go and 3-year reservations). That API has no sizes, so vCPU and memory come from SkyPilot's catalog, which reads them from Azure. Refuse a server with two prices.
- [ ] **Step 4: Run script and test** → PASS. **Step 5: Commit** `feat: bring in Azure's prices, with a script that refreshes them`

### Task 3: One table of clouds

**Files:** Create `src/pricing/clouds.ts`, `src/pricing/servers.ts`; delete `src/pricing/aws-instances.ts`; modify `src/pricing/catalog.ts` and its users in SDK, CLI and console; test `src/__tests__/servers.test.ts` (replaces `aws-instances.test.ts`).

**Interfaces — Produces:**
```ts
type CloudId = 'aws' | 'azure' | 'google';           // CLOUD_IDS holds them in this order
interface CloudServer { id; vcpu; memoryGiB; hourlyUsd; threeYearHourlyUsd: number | null; burstable; arm }
interface TrafficTier { upToGiB: number | null; perGiB: number }
interface GpuMachine { server: string; gpus: number; hourlyUsd: number; threeYearHourlyUsd: number | null }  // prices per GPU
interface Cloud { id; name; listPrice; region; pricesPublished; typicalServer; families; servers;
                  diskGiBMonthUsd; internetTiers; readBackTiers; gpus: Record<GpuModel, GpuMachine> }
const CLOUDS: Record<CloudId, Cloud>
findServer(cloud, name): CloudServer | undefined
completionsOf(cloud, typed): string[]                // names it could still become
closestServers(cloud, name): string[]                // at most 4
cheapestFit(cloud, vcpu, memoryGiB): CloudServer
unknownServerMessage(cloud, name): string
isFargate(cloud, name): boolean
```

- [ ] **Step 1: Failing tests.** For each cloud: every listed server is found by its own name, in capitals and with spaces around it. `Standard_D2as_v5`, `standard d2as v5`, `D2as v5` → `D2as_v5`. Every beginning of `Standard_D2as_v5` has completions. `m5d.large` → `m5.large` first; `D2ds_v5` → `D2s_v5` among them; `e2-standard-3` → `e2-standard-2` first; `nonsense`, `.` and `` → none. `m7i.large` at Azure → "AWS server". Cheapest fit is never burstable or Arm, for five sizes at each cloud, and exists for 64 vCPU and 512 GiB. Free traffic: 100, 100 and 200 GiB.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Suggestions use edit distance (at most 2) over the cloud's names, so no cloud needs its own rule. **Step 4: All suites** → PASS, AWS numbers unchanged.
- [ ] **Step 5: Commit** `refactor: describe AWS, Azure and Google Cloud in one table`

### Task 4: Say in `lemnis.yaml` where a service runs today

**Files:** Modify `src/schema/manifest.ts`; create `src/schema/starter.ts`; tests `manifest-guards.test.ts`, `sdk.test.ts`.

**Interfaces — Produces:**
- `today: CloudId | { aws: string } | { azure: string } | { google: string }`, `usage: { egress?, from_aws?, from_azure?, from_google? }`
- `runsOn(service): { cloud: CloudId; server?: string }`, AWS when the file does not say
- `readBackGiB(service): number`
- `createStarterManifestYaml(name, { cloud = 'aws', server, storageGiB = 20, egressGiB = 500, readBackGiB = 50 })`

- [ ] **Step 1: Failing tests.** Each cloud with and without a server. Two clouds in one `today`, or an unknown one → "name one cloud". An unknown server → path `services.web.today.azure`, a suggestion, and `today: azure` as the way out. A server on a GPU service → "write today: azure". `from_aws` on an Azure service → "use from_azure". Arm warning for `D2ps_v5` and `t2a-standard-2`. The starter file for every server of every cloud parses to the same size. Existing AWS files parse as before.
- [ ] **Steps 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat: say in lemnis.yaml which cloud a service runs on`

### Task 5: Compare with the cloud the service runs on

**Files:** Modify `src/estimator/*`, `src/sdl/generator.ts`, CLI and console for the new names; tests `estimator.test.ts`, `reference.test.ts`.

**Interfaces — Produces:**
```ts
interface ServiceEstimateLine { service; specSummary; cloud: CloudId; baselineLabel; cloudMonthlyUsd; cloudThreeYearMonthlyUsd: number | null; … }
interface CloudTraffic { cloud: CloudId; egressGiB; egressMonthlyUsd; readBackGiB; readBackMonthlyUsd }
interface ProjectSavingsEstimate { …; clouds: CloudTraffic[]; totalCloudMonthlyUsd; totalCloudThreeYearMonthlyUsd: number | null; totalLemnisMonthlyUsd; … }
cloudNames(ids): string                              // "AWS", "AWS and Azure", …
listPriceName(ids): string                           // "on demand" or "pay as you go"
interface ReferenceEstimate { id; label; size; clouds: Record<CloudId, { baselineLabel; monthlyUsd; threeYearMonthlyUsd: number | null; savedPercent }>; lemnisMonthlyUsd }
fargateEstimate(): { label; size; monthlyUsd; threeYearMonthlyUsd; lemnisMonthlyUsd; savedPercent }
```
Reference rows: `web-api`, `web-api-traffic`, `memory` (2 vCPU, 16 GiB, 20 GiB disk), `h100`, `a100`.

- [ ] **Step 1: Failing tests.** The AWS numbers of the Global Constraints. Azure and Google web API, H100 and A100 against hand-computed values from the generated files. Google traffic: 500 GiB → 300 × 0.085; read back at 0.12. Two clouds in one file: each keeps its own free traffic. A100 on Google: 3-year total `null`, and a note. "On demand, Google Cloud only rents the H100 in machines of 8". Limits stay at or below half for every cloud.
- [ ] **Steps 2–4:** FAIL → implement → PASS in all suites. **Step 5: Commit** `feat: estimate the saving against AWS, Azure or Google Cloud`

### Task 6: Neutral names on the blockchain side

**Files:** Modify `protocol-28/{compute,billing}/main.mo`, `src/canisters/idl.ts`, `protocol-28/tests/src/{compute,billing}.test.ts`, `console/src/runtime/*`, demo console sections, `console/src/__tests__/demo.test.ts`.

**Interfaces — Produces:** `cloudHourlyMicroUsd`, `cloudEquivalentMicroUsd`; errors "An Akash deployment needs the cloud price it is compared against" and "Price limit is above half the cloud price; set acceptSmallerSaving to allow it".

- [ ] **Step 1:** Change the tests first → FAIL in both canisters and in the interface comparison. Saved demo data with the old names is ignored.
- [ ] **Steps 2–3:** Rename → PASS, zero compiler warnings. **Step 4: Commit** `refactor: name the comparison price after no single cloud`

### Task 7: The website and the command line

**Files:** Create `CloudServerField.tsx` (replaces `AwsServerField.tsx`); modify the components, texts, `App.tsx`, `index.html`, `cli.ts`, `formatters.ts`; tests `site.test.tsx`, `cli.test.ts`.

**Interfaces — Consumes:** Tasks 3–6. **Produces:** `CloudServerField({ cloud, server, onCloudChange, onServerChange })`, a radio group "Where does it run today?" and the field "Server you run today". `lemniskit init [name] --aws | --azure | --google <server>`, one at a time.

- [ ] **Step 1: Failing tests.** Each cloud: choose it, type a server, see the estimator's numbers. Switching keeps disk and traffic and remembers each cloud's server. A server from another cloud names that cloud. A server without a 3-year price shows two bars and says why. The full estimate opens with the same cloud and server. The price table has the columns Workload, AWS, Azure, Google Cloud, LEMNIS and the estimator's numbers. The headline and page title say "cloud bill", and the claim is checked for all three clouds. `init --azure D2as_v5` works; two clouds at once is refused.
- [ ] **Steps 2–4:** FAIL → implement → PASS. **Step 5: Commits** `feat: let visitors pick AWS, Azure or Google Cloud`, `feat: start lemnis.yaml from an Azure or Google server`

### Task 8: The documents

**Files:** `README.md`, `CLAUDE.md`, `docs/{PRICING,ARCHITECTURE,ROADMAP,SECURITY}.md`; test `published-prices.test.ts`.

- [ ] **Step 1: Failing test.** Every document has the new five-row table, `| label (size) | AWS | Azure | Google | LEMNIS | saved |`, the dates of all price lists, and the sentences about 3-year plans.
- [ ] **Steps 2–3:** Write → PASS. **Step 4: Commit** `docs: compare with AWS, Azure and Google Cloud`

---

## After the last task

- [ ] All four suites from a fresh copy, types, `npm audit`, `npm run build`
- [ ] The real flows in a real browser, on a phone and a computer: each cloud, spellings, mistakes, no 3-year price, two clouds in one file, demo console, command line. Screenshots, a short video, and a review of both
- [ ] Self-review of the whole change against the spec and the Review Focus
- [ ] Push, update the pull request, check the online tests
