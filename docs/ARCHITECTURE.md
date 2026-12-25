# LEMNIS CLOUD PLATFORM
## Enterprise Architecture Whitepaper v3.2

> **The Decentralized AWS/GCP/Azure Alternative**

**Target Market:** Cost-Constrained Engineering Teams • Web3 dApps • Independent Developers • DAOs • Enterprise  
**MVP Budget:** $25,000 | **Timeline:** 12-16 weeks  
**Primary Stack:** ICP (Internet Computer Control Plane) + Akash Network (Container & GPU Compute)  
**Core Differentiators:** Price Limit at Half of the Customer's Cloud Price • No Lock-In • Public, Tested Control Plane • Progressive SNS DAO Governance

## What exists today

LEMNIS is in development and not open for customers. This document describes the whole design; the table says which parts are real.

| Part | State |
|------|-------|
| Estimator, `lemnis.yaml` checks and Akash file (`@lemnis/sdk` and the `lemniskit` command) | Work |
| Website and demo console | Work, with sample data in the browser. The Internet Computer can serve them ([WEBSITE.md](WEBSITE.md)) |
| Five Protocol 28 canisters | Built and tested, not launched |
| `akash-bridge` | Designed, not built. No container has run through LEMNIS yet |
| Sign-in with Internet Identity, signed CLI calls, payments | Not built |
| Review by an outside security expert | Not done |

---

# TABLE OF CONTENTS

0. [Changelog](#section-0-changelog)
1. [Executive Overview](#section-1-executive-overview)
2. [Cloud Account & Governance Model](#section-2-cloud-account--governance-model)
3. [DAO Governance Architecture](#section-3-dao-governance-architecture)
4. [IAM System](#section-4-iam-system)
5. [Resource Model Architecture](#section-5-resource-model-architecture)
6. [Compute Architecture](#section-6-compute-architecture)
7. [Storage Architecture](#section-7-storage-architecture)
8. [Networking Architecture](#section-8-networking-architecture)
9. [Observability Platform](#section-9-observability-platform)
10. [Developer Tools & Experience](#section-10-developer-tools--experience)
11. [Billing & Pricing](#section-11-billing--pricing)
12. [Security, Confidentiality & Compliance](#section-12-security-confidentiality--compliance)
13. [Multi-Chain Strategy](#section-13-multi-chain-strategy)
14. [MVP Scope ($25K)](#section-14-mvp-scope-25k)
15. [12-Month Roadmap](#section-15-12-month-roadmap)

---

# SECTION 0: CHANGELOG

## v3.2 (December 2026)

This version replaces numbers that had no source and claims that the code did not back.

1. **Prices have sources (§11).** AWS and Azure numbers come from Amazon's and Microsoft's official price lists, Google Cloud numbers from a public list made from Google's price API, Akash numbers from Akash's own provider software and price pages. The estimator computes the price table, and a test compares it with this document.
2. **Savings corrected (§11.4).** Against AWS, a small web API saves an estimated 62%, not 69%, because it is now compared with the cheapest AWS server that fits. An H100 saves 50%, not 58%: v3.1 used `$2.40` an hour without a source and counted only a quarter of the CPU and memory cost.
3. **ICP storage corrected (§7.1).** 100 GiB costs about $114.31 a month, not `$44.60`. That is about 50 times the price of Amazon S3.
4. **The price limit is enforced on chain (§5.2, §6.4).** Before, a request could carry any limit. `compute` now refuses a limit above half of the price at the customer's cloud unless the customer accepts a smaller saving, refuses a lease without a price, and never revives a closed or failed deployment.
5. **Plans and working parts are told apart.** v3.1 described the Akash bridge, Internet Identity sign-in, team roles on deployments and a live console as if they existed.
6. **"Audited" is gone (§12.3).** The canisters have automated tests that call the compiled programs as an owner, a stranger and an anonymous caller. No outside expert has reviewed them.
7. **Azure and Google Cloud are compared too (§11.4).** Each service in `lemnis.yaml` says which cloud it runs on, and its price limit follows that cloud's price. Google Cloud is the closest race: there a small web API saves 52%.

## v3.1 (November 2026)

1. **Corrected Pricing & Cost Model (§7, §11):** Amazon S3 costs `$2.30` a month for 100 GB, not `$25`. ICP storage is for small control-plane state only. The Akash CPU rates of v3.0 made a small server dearer than on AWS. Plan allowances were off by a factor of 1,000. AWS's 3-year plan and the traffic still paid to AWS (`from_aws`) are disclosed. *(v3.2 corrects the rates again.)*
2. **Corrected Blockchain Comparison (§1.3):** Replaced the inaccurate claim that Solana/Arbitrum/Avalanche lack persistent state with the true ICP differentiators (large low-cost orthogonal stable memory, native HTTP serving, HTTPS outcalls, autonomous timers, and reverse gas).
3. **Eliminated Brand Drift (§5.1):** Renamed legacy `Nexus Resource Name (NRN)` to **LEMNIS Resource Name (`LRN`)**.
4. **Added ICP-to-Akash Bridge & Chain-Key Path (§6.5–6.6):** Replaced the hand-waved canister-to-Akash arrow with a design in two phases: first a stateless `akash-bridge`, later signing by the canisters themselves with ICP Chain-Key ECDSA (`sign_with_ecdsa`).
5. **Added Confidentiality & Secrets Threat Model (§2.3, §12.2):** Explicitly documented that ICP subnet node providers can inspect canister memory and Akash providers can inspect container env vars — prohibiting plaintext customer secrets on-chain and detailing client-side encryption / vetKD.
6. **Resolved Edge Decentralization Contradiction & Added SNS Safeguards (§3, §12):** Separated direct censorship-resistant ICP Boundary Node access from optional Enterprise WAF/Edge tiers, integrated **ICP SNS (Service Nervous System)** governance with 48-hour emergency ratification and 7-day sunset clauses, and separated **Implemented Protocol 28 Controls** from **Target Compliance Roadmap**.

---

# SECTION 1: EXECUTIVE OVERVIEW

## 1.1 Platform Vision

LEMNIS is a **decentralized cloud platform** for containers and GPUs, without hyperscaler lock-in or hyperscaler margins. It pairs a public control plane on a blockchain with a marketplace for compute:

- **ICP (Internet Computer Protocol) — Control Plane (`Protocol 28`):** Accounts and teams, the state and price limit of every deployment, prepaid credit, and the record of what was charged.
- **Akash Network — Compute Plane:** A marketplace where data centers bid to run containers and GPUs. Compared with the prices of AWS, Azure and Google Cloud without a contract, we estimate **52% to 62% less** for a small web API and **50% to 69% less** for an H100 (§11.4).
- **IPFS / Storacha / Arweave — Bulk Object Plane (planned for Q2):** Decentralized storage for large files. Until then, files stay where they are.

## 1.2 Value Proposition

| Problem | Traditional Cloud (AWS/GCP/Azure) | LEMNIS Solution |
|---------|-----------------------------------|-----------------|
| **Bill Shock & Lock-In** | Steep on-demand rates; steep discounts require 1–3 year commitments | A price limit at **half of what the customer's cloud charges** on demand, enforced on chain, without a commitment. If nobody bids below it, nothing runs |
| **Egress Taxes** | `$0.08` to `$0.09` per GiB sent to the internet, after 100 to 200 GiB a month free | Akash's standard price list has no charge for traffic, and LEMNIS adds none |
| **Single Points of Failure** | Regional control-plane outages take down dependent services | Replicated ICP control plane + portable OCI containers across independent providers |
| **Vendor Lock-In** | Proprietary APIs and non-portable IAM/infra primitives | Standard Docker/OCI images, open `lemnis.yaml`, deterministic Akash SDL v2.0 |
| **Opaque Metering** | Delayed, complex billing lines | Every charge is recorded on chain in millionths of a dollar, and the same usage report is never charged twice |
| **Governance** | Zero customer input on pricing or protocol changes | Progressive ICP SNS DAO governance with capped protocol markup (≤ 25%) |

## 1.3 Why ICP + Akash

**ICP is uniquely engineered to run an on-chain cloud control plane:**

| Capability | ICP | Solana | Arbitrum | Avalanche |
|------------|-----|--------|----------|-----------|
| Orthogonal persistent memory (hundreds of GiB/canister) | ✅ (~$13.70/GiB-yr) | ❌ (high rent/account limits) | ❌ (expensive L2 calldata/state) | ❌ (high storage cost) |
| Autonomous execution (native on-chain timers) | ✅ | ❌ (external keepers) | ❌ (external keepers) | ❌ (external keepers) |
| Direct certified HTTP/Web serving | ✅ | ❌ | ❌ | ❌ |
| Native HTTPS outcalls to Web2/APIs | ✅ | ❌ (needs oracle) | ❌ (needs oracle) | ❌ (needs oracle) |
| Reverse gas model (end-users pay $0 gas) | ✅ | ❌ | ❌ | ❌ |
| Chain-Key ECDSA / threshold signing (vetKD) | ✅ | ❌ | ❌ | ❌ |

> **Important architectural boundary:** ICP is a good home for a control plane, but not for files: a GiB there costs about $1.14 a month, **about 50 times as much as on Amazon S3** (`$0.023`). LEMNIS uses ICP only for accounts, price limits, billing records and small settings files, and sends containers and GPUs to **Akash Network**.

**Akash runs the containers:**
- Data centers bid for each deployment. Our estimates are 52% to 62% below AWS, Azure and Google Cloud for a small web API and 50% to 69% for an H100, our markup included (§11.4)
- Standard Docker/OCI images: customers move existing containers without rewriting them
- Its default price list has no charge for traffic

## 1.4 Target Users

| Segment | Use Cases | Core Pain Point Solved |
|---------|-----------|------------------------|
| **Cost-Squeezed Engineering Teams** | Production APIs, background workers, AI/GPU inference | Cloud bill outgrew budget without ability to sign a 3-year contract |
| **Web3 Developers** | Indexers, RPC relays, oracle nodes, DAO backends | Eliminating centralized AWS dependencies under decentralized apps |
| **Indie Developers** | Side projects, SaaS MVPs, static frontends | Predictable prepaid USD credits, zero surprise egress invoices |
| **DAOs & Enterprises** | Verifiable governance apps, censorship-resistant services | Auditable on-chain control plane and open portable deployments |

---

# SECTION 2: CLOUD ACCOUNT & GOVERNANCE MODEL

## 2.1 Hierarchy (Best of AWS/GCP/Azure)

```
┌─────────────────────────────────────────────────────────────────┐
│                    TENANT (Principal Identity)                   │
│  Root cryptographic identity — Internet Identity or Ed25519 CLI │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │           ORGANIZATION (Billing & IAM Boundary)          │    │
│  │  Prepaid USD Credits & Cycles • RBAC Members             │    │
│  ├─────────────────────────────────────────────────────────┤    │
│  │                                                          │    │
│  │  ┌─────────────────┐  ┌─────────────────┐              │    │
│  │  │  PROJECT        │  │  PROJECT        │              │    │
│  │  │  "shop-api"     │  │  "ml-inference" │              │    │
│  │  ├─────────────────┤  ├─────────────────┤              │    │
│  │  │ ┌─────────────┐ │  │ ┌─────────────┐ │              │    │
│  │  │ │ ENV:dev     │ │  │ │ ENV:staging │ │              │    │
│  │  │ ├─────────────┤ │  │ ├─────────────┤ │              │    │
│  │  │ │ ENV:prod    │ │  │ │ ENV:prod    │ │              │    │
│  │  │ └─────────────┘ │  │ └─────────────┘ │              │    │
│  │  └─────────────────┘  └─────────────────┘              │    │
│  └─────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
```

## 2.2 Security Boundaries

| Boundary | Isolation Mechanism | Cross-Access Policy |
|----------|---------------------|---------------------|
| **Tenant (Principal)** | Cryptographic `Principal` identity; anonymous principal (`2vxsx-fae`) strictly rejected | Never shared; people join a team with a code that works once |
| **Organization** | On-chain membership table (`#owner \| #developer \| #viewer`). Deployments and billing still belong to one principal; sharing them with the team is planned | Invite code created by an owner |
| **Project** | A name on each deployment | Planned: access by team role |
| **Environment** | Planned: its own deployment and Akash lease (`dseq`) per environment | Planned: promotion with `lemniskit deploy` |

## 2.3 Core Data Types & Confidentiality Boundary

```typescript
interface Organization {
  id: string;                       // org-{n}
  name: string;                     // 2-64 chars
  owner: Principal;                 // Root ICP Principal
  members: Array<[Principal, 'owner' | 'developer' | 'viewer']>;
  createdAt: bigint;                // Nanosecond IC timestamp
}

interface BillingAccount {
  owner: Principal;
  balance: bigint;                  // ICP cycles balance
  creditsMicroUsd: bigint;          // Prepaid USD credits (1 USD = 1_000_000)
  grantedMicroUsd: bigint;
  spentMicroUsd: bigint;
  cloudEquivalentMicroUsd: bigint;  // What the same usage would have cost at the customer's cloud, without a contract
}

interface Deployment {
  id: string;                       // dep-{n}
  project: string;
  owner: Principal;
  target: 'icp' | 'akash';
  image: string;                    // Pinned OCI image reference
  cpuMilli: number;                 // 100..64000
  memoryMiB: number;                // 128..524288
  storageMiB: number;               // 0..2097152
  gpuCount: number;                 // 0..8
  region?: string;
  cloudHourlyMicroUsd: bigint;      // What the service costs at the customer's cloud, without a contract
  maxHourlyMicroUsd: bigint;        // The most the customer pays, markup included
  acceptSmallerSaving: boolean;     // The customer allows a limit above half the cloud price
  actualHourlyMicroUsd?: bigint;    // What the customer pays, markup included
  providerUri?: string;
  dseq?: string;
  state: 'pending' | 'creating' | 'active' | 'updating' | 'closing' | 'closed' | 'failed';
}
```

> **Confidentiality Notice (Critical Security Constraint):** ICP subnet node providers have host-level access to canister memory, and Akash compute providers have host-level access to running containers and environment variables. Therefore, **plaintext secrets (API keys, database passwords, private keys) MUST NOT be stored in `lemnis.yaml` or on-chain canister state.** Non-secret runtime configuration goes in `env`; confidential secrets require client-side envelope encryption / external KMS (Phase 1) or ICP **vetKD** threshold key derivation + TEE/Confidential Compute providers (Phase 2+).

---

# SECTION 3: DAO GOVERNANCE ARCHITECTURE

## 3.1 Progressive Decentralization via ICP SNS

LEMNIS transitions from founder/controller-operated MVP canisters to full community governance through the **Internet Computer Service Nervous System (SNS)** — ICP's own DAO framework where canister upgrades require on-chain neuron consensus rather than trusted multisig operators.

```
┌─────────────────────────────────────────────────────────────────┐
│                    LEMNIS SNS DAO (Post-PMF)                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │           STAKED NEURONS (Token Holders)                 │    │
│  │   Dissolve-delay weighted voting • Proposal submission   │    │
│  └───────────────────────────┬─────────────────────────────┘    │
│                              │                                   │
│                              ▼                                   │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │         SECURITY & GOVERNANCE COUNCIL (7-of-11)          │    │
│  │   Time-bounded emergency pause ONLY (48h ratification)   │    │
│  └───────────────────────────┬─────────────────────────────┘    │
│                              │                                   │
│         ┌────────────────────┼────────────────────┐             │
│         ▼                    ▼                    ▼             │
│  ┌─────────────┐     ┌─────────────┐     ┌─────────────┐       │
│  │  TECHNICAL  │     │  TREASURY   │     │   GRANTS    │       │
│  │  COMMITTEE  │     │  COMMITTEE  │     │  COMMITTEE  │       │
│  │             │     │             │     │             │       │
│  │ • Canister  │     │ • Reserves  │     │ • Developer │       │
│  │   WASM hash │     │ • Pricing   │     │   bounties  │       │
│  │ • Audits    │     │   oracle    │     │ • Ecosystem │       │
│  └─────────────┘     └─────────────┘     └─────────────┘       │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## 3.2 Proposal Types & Anti-Capture Safeguards

| Proposal Type | Quorum | Approval Threshold | Execution Timelock | Safeguard |
|---------------|--------|--------------------|--------------------|-----------|
| **Parameter Change** (markup ≤ 25%, quotas) | 5% | 50% + 1 | 24 hours | Hard protocol cap prevents markup > 2500 bps |
| **Protocol / Canister Upgrade** | 10% | 66% supermajority | 7 days | Reproducible Wasm SHA-256 verification required |
| **Emergency Security Pause** | Council | 7-of-11 multisig | Immediate | **Mandatory 48h community ratification & 7-day auto-sunset** |
| **Budget / Treasury Allocation** | 10% | 60% | 48 hours | Epoch spending cap (≤ 5% treasury per quarter) |
| **Grant Approval** | 5% | 50% + 1 | 24 hours | Milestone-gated disbursement |
| **Council Election** | 15% | Ranked choice | 14 days | Staggered 6-month terms; recallable via proposal |

## 3.3 Token Economics (Deferred Until Post-PMF)

| Allocation | % | Vesting / Lock |
|------------|---|----------------|
| Community Treasury (SNS) | 30% | On-chain DAO-controlled |
| Ecosystem Grants | 20% | 5-year milestone distribution |
| Core Team | 20% | 4-year linear, 1-year cliff |
| Investors | 15% | 2-year linear, 6-month cliff |
| Public SNS Swap | 10% | Neuron dissolve-delay tiers |
| Protocol Liquidity | 5% | 1-year lock |

**MVP Policy:** No governance token is launched before verified product-market fit. MVP billing uses **prepaid USD credits** and **ICP cycles** only.

---

# SECTION 4: IAM SYSTEM

## 4.1 Identity Providers & Unified Principal Model

```
┌──────────────────┬────────────────────┬─────────────────────────┐
│ Internet Identity│ Local Ed25519 Key  │ Enterprise OIDC / SAML  │
│ (Web Console)    │ (lemniskit CLI/CI) │ (Phase 3 Federation)    │
└────────┬─────────┴─────────┬──────────┴────────────┬────────────┘
         │                   │                       │
         ▼                   ▼                       ▼
┌─────────────────────────────────────────────────────────────────┐
│            PROTOCOL 28 IDENTITY CANISTER (IAM)                   │
│  Principal Registry • Orgs & RBAC • Single-Use Link Codes        │
└─────────────────────────────────────────────────────────────────┘
```

## 4.2 Authentication & Linking Flow

1. **Web Console (planned):** Sign-in without a password through **Internet Identity** (FIDO2 WebAuthn). Today's demo console uses sample people.
2. **CLI & CI/CD (planned):** A local Ed25519 key with `0600` permissions, so it also works without a browser. Today the CLI works offline and signs nothing.
3. **Team Invites (in `identity`):** An `#owner` registers a code for a role. The client should create it from at least 128 random bits; the canister accepts it once, within 10 minutes and while its creator is still an owner, and adds the new principal to the organization.
4. **Anonymous Callers Refused (in all five canisters):** Every change and every private read rejects `Principal.isAnonymous(msg.caller)`.

## 4.3 Roles & Permissions

`identity` records roles and decides who may change them. The other canisters do not consult them yet: a deployment, a bucket or an account belongs to the principal that made it.

| Role | Today (`identity/main.mo`) | Planned (`service:action:resource`) |
|------|----------------------------|-------------------------------------|
| `#owner` | Invites people, changes roles, removes members | `org:*`, `iam:*`, `billing:*`, `compute:*` |
| `#developer` | Sees the organization and its members | `compute:deploy`, `compute:close`, `storage:write` |
| `#viewer` | Sees the organization and its members | `compute:read`, `billing:read`, `logs:read` |
| `Controller / Bridge` | Canister upgrades, `authorizedChargers` allowlist, credit grants, deployment state changes | Hardware-backed controller / SNS governance |

---

# SECTION 5: RESOURCE MODEL ARCHITECTURE

## 5.1 LEMNIS Resource Name (LRN)

*(Corrected from legacy "NRN" in v3.0 to eliminate brand drift.)*

```
lrn:{partition}:{service}:{region}:{org-id}:{resource-type}/{resource-id}

Examples:
lrn:lemnis:compute:us-east:org-0:deployment/dep-14
lrn:lemnis:storage:icp-mainnet:org-0:bucket/app-config
lrn:lemnis:database:icp-mainnet:org-0:table/feature_flags
lrn:lemnis:canister:icp-mainnet:org-0:canister/ryjl3-tyaaa-aaaaa-aaaba-cai
```

## 5.2 Deployment Lifecycle State Machine

Enforced inside `protocol-28/compute/main.mo`:

```
#pending ──▶ #creating ──▶ #active ◀──▶ #updating
    │            │            │             │
    └────────────┴── close ───┴─────────────┘
                       │
                       ▼
                   #closing ──▶ #closed

Every state except #closed can also end in #failed (no bid below the limit, or an error at Akash).
```

- The owner asks for a deployment with `requestDeployment()` and ends it with `requestCloseDeployment()`. A deployment without an Akash lease goes straight to `#closed`.
- Every other move is a report from the bridge through `transitionDeployment()`, which only the bridge and the canister's controllers may call.
- A deployment becomes `#active` only with a lease price at or below the customer's limit.
- `#closed` and `#failed` are final. A late report cannot bring a deployment back and start charging for it again.
- Changing a running deployment (`#updating`) is prepared in the state machine, but there is no request for it yet.

For native ICP compute instances, `compute/main.mo` enforces strict non-reversible termination:
- `#running` → `stopInstance` → `#stopped`
- `#stopped` → `startInstance` → `#running`
- `#running | #stopped` → `terminateInstance` → `#terminated` *(terminal state; cannot be stopped or restarted)*

---

# SECTION 6: COMPUTE ARCHITECTURE

## 6.1 Compute Tiers

| Tier | Runtime | Best For | Typical Cost |
|------|---------|----------|--------------|
| **Akash Containers** | Docker / OCI on Kubernetes | REST APIs, SaaS backends, workers | About $24 a month for 2 vCPU and 8 GiB (estimate, our markup included) |
| **Akash GPU** | NVIDIA H100 / A100 containers | LLM inference, training, media ML | H100 from `$2.55` to `$3.16` an hour, A100 from `$1.07`, before our markup |
| **ICP Canisters** | WebAssembly (`Protocol 28`) | Accounts, price limits, billing records | About `$1.37` per trillion cycles, `$1.14` per GiB a month |
| **Edge Functions (Year 2)** | V8 / WASM isolates | Auth hooks, lightweight transforms | Per invocation |

## 6.2 When to Use Each

| Workload | Recommended Tier | Rationale |
|----------|------------------|-----------|
| **Existing Docker API / Microservice** | Akash Container | No rewrite; an estimated 52% to 62% less than the cheapest server that fits at AWS, Azure or Google Cloud |
| **GPU Inference (H100)** | Akash GPU | An estimated 50% to 69% less than the three clouds charge without a 3-year commitment |
| **GPU Inference (A100)** | Akash GPU, if a provider bids low enough | An estimated 44% to 62% less at typical prices. Against AWS and Azure that is below our promise |
| **Tamper-Proof Control Plane / Registry** | ICP Canister | Replicated consensus, state that survives upgrades, certified HTTP |
| **Databases and files** | Where they are today | See §7.1 |

## 6.3 Autoscaling & Deployment Strategies (Q3)

- **Rolling / In-Place Manifest Update:** When only container image tag, non-secret `env`, or command changes, the Akash deployment updates in place and **preserves the provider lease and public URL**.
- **Blue/Green Replacement:** When CPU, memory, GPU, placement group, or public ports change, a new deployment (`version + 1`) spins up alongside the live one; once `#active`, traffic switches and the old lease closes.

## 6.4 Enforced Price Limit

Every Akash deployment in `compute` carries two hourly prices in millionths of a dollar: what the service costs at the customer's cloud without a contract (`cloudHourlyMicroUsd`) and the most the customer will pay (`maxHourlyMicroUsd`).

```
maxHourlyMicroUsd    ≤ cloudHourlyMicroUsd / 2            unless acceptSmallerSaving is true
highest provider bid = maxHourlyMicroUsd / (1 + markupBps / 10000)
```

- `requestDeployment()` refuses a limit that breaks the first line. A customer who accepts a smaller saving sets `max_monthly_price` in `lemnis.yaml`.
- The generated Akash file asks for bids at or below the second line.
- `transitionDeployment()` refuses a lease that costs more than the limit, and a running deployment without a price.

**If the market cannot deliver the saving, LEMNIS does not run the deployment.** The cloud price comes from the SDK on the customer's side. The canister does not check it against a price list.

## 6.5 ICP-to-Akash Bridge & Chain-Key Path

*Designed, not built. `compute` and `billing` already accept its reports (`transitionDeployment()` and `recordUsage()`). `compute` still lacks two things it needs: a list of the deployments that wait for it, and the ports, environment, command and GPU model of each service.*

A canister cannot open mTLS connections to Akash providers, and a private key in canister memory could be read by node operators. LEMNIS therefore plans a bridge in two phases:

1. **Phase 1 (launch, run by the operator):** `akash-bridge` will run outside the Internet Computer and hold the operator's Akash API key or wallet. It will pick up `#pending`, `#updating` and `#closing` deployments, publish them on Akash, take the best bid below the limit, and report the lease, the address and the price back. Every hour it will report usage to `billing`. It will keep at most 24 hours of rent in escrow and close leases that no deployment owns. It keeps no state of its own, so it can restart at any time.
2. **Phase 2 (nobody holds the key):** The canisters will derive their own Akash address with **ICP Chain-Key ECDSA (`sign_with_ecdsa`)** and send signed transactions through **ICP HTTPS outcalls**.

---

# SECTION 7: STORAGE ARCHITECTURE

## 7.1 Storage Tiers & Honest Cost Boundaries

| Storage Tier | Backend | Cost | Durability | Intended Scope |
|--------------|---------|------|------------|----------------|
| **Control-Plane Blob Store** | Protocol 28 `storage` canister (ICP) | About `$1.14` per GiB a month | Replicated by the subnet | Small settings files and manifests (≤ 2 MiB each) |
| **Control-Plane Key-Value DB** | Protocol 28 `database` canister (ICP) | About `$1.14` per GiB a month | Replicated by the subnet | Feature flags, metadata |
| **Ephemeral Server Disk** | Akash container storage | `$0.02` per GiB a month by default | Gone when the container closes | Scratch space, caches, model weights |
| **Bulk Hot Object Storage (planned, Q2)** | IPFS + Storacha pinning | To be checked before launch | Content-addressed, pinned | User uploads, media, backups |
| **Permanent Archive (planned, Q2)** | Arweave | To be checked before launch | Pay once, kept permanently | Audit snapshots, immutable artifacts |

> **Honest Economic Warning:** 100 GiB costs **$2.30** a month on Amazon S3 Standard and about **$114.31** in ICP canisters, about 50 times as much. LEMNIS never markets canister storage as a replacement for S3. Customers' files and databases stay where they are; the estimator counts what their cloud charges to read from them (§8.2).

## 7.2 Hardened Protocol 28 Storage & Database Isolation

Both `protocol-28/storage/main.mo` and `protocol-28/database/main.mo` enforce structural tenant isolation:
- **Nested Maps (No Flat String Prefixing):** Objects live in `Map<BucketId, Map<ObjectKey, StorageObject>>` and records live in `Map<TableName, Map<RecordId, Record>>`. Cross-bucket overwrite and cross-table prefix leakage are structurally impossible.
- **Strict Naming & Path Validation:** Bucket names must match `[a-z0-9-]` (3–63 chars, no `/`); object keys reject leading `/` and `..` traversal; table names match `[a-z0-9_-]` (3–63 chars).
- **Private-by-Default ACLs & Bounded Quotas:** Buckets default to `isPublic = false`, all reads require ownership (or explicit public flag for storage), `objectCount`/`totalSize`/`recordCount` stay exact across overwrites and deletes, and per-owner quotas limit how much one person can store. `database` limits the number and length of fields, not yet their total size.

---

# SECTION 8: NETWORKING ARCHITECTURE

## 8.1 Dual-Path Request Flow

```
                       ┌───────────────────────────────────────────────┐
                       │                 CLIENT / USER                 │
                       └───────────┬───────────────────────┬───────────┘
                                   │                       │
         Path A: Trustless Direct  │                       │  Path B: Optional Managed Edge
                                   ▼                       ▼
                      ┌─────────────────────┐   ┌─────────────────────┐
                      │ ICP Boundary Nodes  │   │ Optional Enterprise │
                      │ (Certified HTTPS)   │   │ Edge / WAF / CDN    │
                      └──────────┬──────────┘   └──────────┬──────────┘
                                 │                         │
                                 ▼                         ▼
                      ┌─────────────────────┐   ┌─────────────────────┐
                      │ Protocol 28 / Asset │   │ Akash Provider      │
                      │ Canisters (ICP)     │   │ Ingress (TLS 1.3)   │
                      └─────────────────────┘   └─────────────────────┘
```

- **Path A (Censorship-Resistant Default):** Direct access to ICP canisters and Akash provider ingress endpoints with zero centralized proxy bottleneck.
- **Path B (Optional Enterprise Edge):** Customers needing custom domains, managed WAF, geo-routing, or L7 DDoS scrubbing can optionally place an edge CDN/WAF in front of their Akash URIs.

## 8.2 Hybrid Data Gravity (`from_aws`, `from_azure`, `from_google`)

Many teams move their containers and keep their databases or files where they are. The cloud charges for data that leaves it: **`$0.09` per GiB** at AWS, `$0.087` at Azure and `$0.12` at Google Cloud. `usage.from_aws` in `lemnis.yaml` (or `from_azure`, `from_google`) tells the estimator how much data that is; the cost is added to the LEMNIS side in full. Without a `region` near the data, the SDK warns about latency.

---

# SECTION 9: OBSERVABILITY PLATFORM

- **Today:** The demo console shows deployment states, charges, credit left and savings for sample data. `lemniskit status` checks whether an Internet Computer endpoint answers.
- **With the First Real Deployments (Q1):** The same screens for the customer's own deployments, and a warning when less than 24 hours of credit is left.
- **Q3 Expansion:** Container logs, Prometheus metrics, alerts (Slack/PagerDuty/Discord/Email) and distributed tracing.

---

# SECTION 10: DEVELOPER TOOLS & EXPERIENCE

## 10.1 Lemniskit CLI (`@lemnis/lemniskit`) & SDK (`@lemnis/sdk`)

```bash
# Start a lemnis.yaml from the server you run today (or --azure D2as_v5, --google e2-standard-2)
lemniskit init my-app --aws m7i.large

# Check the file: limits, mistakes, and settings that look like secrets
lemniskit validate -f lemnis.yaml

# Estimate the saving, offline, from prices with named sources
lemniskit estimate -f lemnis.yaml --markup 20

# Write the Akash file (SDL v2.0) with your price limit in it
lemniskit sdl -f lemnis.yaml -o deploy.yaml

# Check whether a local or mainnet Internet Computer endpoint answers
lemniskit status --network ic

# Show the deployment plan. Submitting it is not possible yet, so this exits with an error
lemniskit deploy -f lemnis.yaml
```

The packages are not on npm yet. In this repository, run `npm run build` once, then `npm run lemniskit -- <command>`.

## 10.2 `lemnis.yaml` Specification (Zod-Validated in `@lemnis/sdk`)

```yaml
version: "1"
project: shop-api
region: us-east                     # Optional provider locality / residency
services:
  api:
    image: ghcr.io/acme/api:1.4.2   # Public OCI image with pinned tag
    cpu: 2                          # vCPU (0.1 - 64)
    memory: 8Gi                     # 128Mi - 512Gi
    storage: 20Gi                   # Ephemeral container disk
    expose:
      - port: 8080
        as: 80                      # Public HTTP ingress
    env:
      NODE_ENV: production          # Non-secret config only!
    today:
      aws: m7i.large                # Optional: the server it runs on now. Or azure: D2as_v5, google: e2-standard-2
    usage:
      egress: 500Gi                 # Monthly outbound internet bandwidth
      from_aws: 100Gi               # Monthly data still read from AWS (RDS, S3). Or from_azure, from_google
  infer:
    image: ghcr.io/acme/infer:2.0.0
    cpu: 8
    memory: 32Gi
    storage: 100Gi
    gpu:
      model: h100
      count: 1
    expose:
      - port: 8000
        to: [api]                   # Private: api and infer share one provider (same placement group)
    # placement: gpu                # Optional own provider; then only public URLs connect the groups
```

---

# SECTION 11: BILLING & PRICING

## 11.1 Dual-Rail Settlement Model

```
PREPAID USD CREDITS (micro-USD, 1 USD = 1,000,000) ─▶ HOURLY IDEMPOTENT METERING ─▶ COMPARISON WITH YOUR CLOUD
ICP CYCLES DEPOSITS (native canister runtime)      ─▶ ALLOWLISTED CHARGERS ONLY   ─▶ AUDITABLE USAGE HISTORY
```

- **No Crypto Friction for Customers:** Companies will pay in advance in US dollars and see what they spend, how long the credit lasts and what their cloud would have charged. There is no checkout yet: today only the platform operator can add credit.
- **Integer Micro-USD Accounting:** All on-chain amounts are whole millionths of a dollar (`1 USD = 1_000_000`), so nothing is lost to rounding.
- **Nothing Counted Twice:** `billing.recordUsage(idempotencyKey, ...)` charges each usage report once, and `grantCredits(..., paymentReference)` credits each payment once.
- **On-Chain Markup Ceiling:** The markup starts at **20% (`2000 bps`)**, and `billing` refuses anything above **25% (`2500 bps`)**. The saving itself is protected by the price limit (§6.4).

## 11.2 Planned Plans

*Not on sale yet, and the prices can still change. 1 trillion cycles cost 1 XDR, about `$1.37`.*

| Plan | Price | ICP Control-Plane Cycles | Included USD Compute Credit |
|------|-------|--------------------------|-----------------------------|
| **Free** | `$0/mo` | 100B cycles (`~$0.14`) | `$2` to try Akash |
| **Indie** | `$9/mo` | 5T cycles (`~$6.85`) | `$9` |
| **Pro** | `$29/mo` | 20T cycles (`~$27.40`) | `$29` |
| **Team** | `$99/mo` | 100T cycles (`~$137.00`) | `$99` |

## 11.3 Where the Prices Come From

Scripts generate the prices of AWS (us-east-1, 2026-12-24) and Azure (East US, 2026-12-25) from Amazon's and Microsoft's official price lists, and those of Google Cloud (us-central1, 2026-12-17) from a public list made from Google's price API. Akash publishes no such list, so its prices were checked by hand: Akash prices checked 2026-12-24.

| Resource | Price | Source |
|----------|-------|--------|
| **Akash vCPU, memory, disk** | `$1.60` per vCPU, `$0.80` per GiB, `$0.02` per GiB of disk a month, times 2 | Defaults in Akash's provider software, doubled because providers set their own prices |
| **Akash traffic** | `$0` | No price in the same defaults |
| **Akash GPU (NVIDIA H100)** | `$2.73` an hour on average, offers from `$2.55` to `$3.16` | Akash's price page and blog |
| **Akash GPU (NVIDIA A100 80GB)** | `$1.49` an hour on average, lowest `$1.07` | Akash's blog and a price tracker |
| **ICP cycles** | `$1.37` per trillion (1 XDR) | Internet Computer documentation |
| **ICP storage** | About `$1.14` per GiB a month | Fee table in the Internet Computer's source code, 13-node subnet |

[PRICING.md](PRICING.md#where-the-numbers-come-from) links every source.

## 11.4 AWS, Azure, Google Cloud and LEMNIS Compared

| Workload, per month | AWS | Azure | Google Cloud | LEMNIS estimate | Saved |
|---|---|---|---|---|---|
| Web API (2 vCPU, 8 GiB, 20 GiB disk) | $64.38 | $64.39 | $50.52 | $24.00 | 52% to 62% |
| Web API with 500 GiB of traffic (2 vCPU, 8 GiB, 20 GiB disk) | $100.38 | $96.39 | $76.02 | $24.00 | 68% to 76% |
| Service with a lot of memory (2 vCPU, 16 GiB, 20 GiB disk) | $84.09 | $84.10 | $67.59 | $39.36 | 41% to 53% |
| H100 inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $5,030.40 | $5,103.43 | $8,082.71 | $2,488.44 | 50% to 69% |
| A100 80GB inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $2,512.54 | $2,689.32 | $3,708.22 | $1,402.20 | 44% to 62% |

730 hours a month, 20% LEMNIS markup included. Each cloud's side is its cheapest server that fits, at the price without a contract. LEMNIS numbers stay estimates until a provider bids.

**When the customer's cloud is the better choice:**

- **With a 3-year contract**, AWS is then cheaper for a service with a lot of memory, an H100 or an A100; Azure for a service with a lot of memory or an A100; Google Cloud for a small web API or a service with a lot of memory.
- **LEMNIS would save less than half** for an A100 on AWS (44%), an A100 on Azure (47%) and a service with a lot of memory on Google Cloud (41%). It then runs only if a provider bids lower or the customer accepts a smaller saving.
- **Very small servers and files** belong on the customer's cloud. 100 GiB of files cost $2.30 a month on Amazon S3 and about $114.31 on the Internet Computer.

---

# SECTION 12: SECURITY, CONFIDENTIALITY & COMPLIANCE

## 12.1 Defense in Depth (Target Design)

```
┌─────────────────────────────────────────────────────────────────┐
│ LAYER 1: NETWORK & INGRESS                                      │
│ Direct Certified ICP Boundary Nodes • Optional Enterprise WAF   │
├─────────────────────────────────────────────────────────────────┤
│ LAYER 2: CRYPTOGRAPHIC IDENTITY & IAM                           │
│ Internet Identity (WebAuthn) • Ed25519 CLI • Anonymous Blocked  │
├─────────────────────────────────────────────────────────────────┤
│ LAYER 3: CANISTER AUTHORIZATION & ISOLATION                     │
│ Controller Allowlists • Nested Bucket/Table Maps • Bid Caps     │
├─────────────────────────────────────────────────────────────────┤
│ LAYER 4: DATA CONFIDENTIALITY                                   │
│ TLS 1.3 • No Plaintext On-Chain Secrets • Client Encryption/KMS │
├─────────────────────────────────────────────────────────────────┤
│ LAYER 5: RUNTIME SANDBOXING                                     │
│ ICP WASM Isolation • Akash Container/Pod Isolation              │
└─────────────────────────────────────────────────────────────────┘
```

## 12.2 Confidentiality & Threat Model

| Asset | Threat | Mitigation |
|-------|--------|------------|
| **Canister Memory (ICP)** | Subnet node providers can read raw canister heap/stable memory | Never store plaintext customer secrets, API keys, or PII on-chain; use client-side encryption or future ICP vetKD |
| **Container Env Vars (Akash)** | Untrusted compute providers have host access to container environment | Document `lemnis.yaml` `env` as non-secret; fetch secrets from customer KMS/Vault over mTLS or run on attested TEE providers |
| **Billing Drain Attack** | Unauthorized caller invoking `billing.charge` or `recordUsage` | Controller-managed `authorizedChargers` allowlist (empty on fresh deploy); anonymous principals prohibited |
| **Cross-Tenant Data Overwrite** | Flat key prefix collisions (`bucket/key` or `table-id`) | Structural isolation via nested `OrderedMap<ContainerId, OrderedMap<ItemId, Value>>` + strict slug/key validation |
| **Canister Memory Exhaustion (DoS)** | Unbounded uploads, records, or deployments | Hard `transient let` quotas per principal, per bucket, per table, and 2 MiB object ceiling |
| **Upgrade State Loss / Stale Constants** | Non-stable variables wiped on upgrade; plain `let` freezing old constants | `persistent actor` + `OrderedMap` state + `transient let` for all error strings, caps, and map helpers |

## 12.3 Implemented Security Controls vs Compliance Roadmap

- **Implemented Today in Protocol 28 (Verified by Automated Tests on the Compiled Canisters):**
  - Anonymous callers are refused on every change and every private read, in all five canisters
  - `billing`: only programs on the `authorizedChargers` list can charge an account, and no usage report is charged twice, no payment credited twice
  - `compute`: price limit, allowed state changes, and final states that cannot be revived
  - `database`: only the owner of a table reads or changes its records
  - `storage`: buckets are separate and private unless the owner makes them public; counters stay exact
  - `identity`: invite codes work once and expire; the last owner cannot be removed, nor the founder by anyone else
- **Known Gaps:** see [SECURITY.md](SECURITY.md#2-known-gaps)
- **Target Compliance Roadmap (Post-MVP Production):**
  - **GDPR Data Residency Controls (`region` pinning):** Q1 Year 1 (in design)
  - **Review of Protocol 28 by an Outside Security Expert:** Before customers' money or data go in, and again before LEMNIS opens to everyone
  - **SOC 2 Type I:** Q4 Year 1
  - **SOC 2 Type II and ISO 27001:** Year 2

---

# SECTION 13: MULTI-CHAIN STRATEGY

| Workload | Primary Infrastructure | Rationale |
|----------|------------------------|-----------|
| **Control Plane / IAM / Billing** | ICP (`Protocol 28`) | Replicated persistence, reverse gas, certified HTTP |
| **Docker APIs & Microservices** | Akash Network | An estimated 52% to 62% less for a small web API than at AWS, Azure or Google Cloud, zero rewrite |
| **AI / GPU Inference** | Akash GPU (future: Render) | An H100 for an estimated 50% to 69% less than without a contract at AWS, Azure or Google Cloud |
| **Hot Bulk Object Storage (planned)** | IPFS + Storacha | Content-addressed; prices still to be checked |
| **Permanent Audit Archives (planned)** | Arweave | Pay-once permanence |

---

# SECTION 14: MVP SCOPE ($25K)

## 14.1 MVP Deliverables

| Category | Included in MVP | Explicitly Deferred |
|----------|-----------------|---------------------|
| **Protocol 28 Control Plane** | Hardened `identity`, `compute`, `billing`, `storage`, `database` canisters + tests that call the compiled programs | Cross-canister composite queries, SNS DAO handover |
| **SDK & Estimator (`@lemnis/sdk`)** | `lemnis.yaml` checks, price lists of AWS, Azure and Google Cloud, Akash prices with sources, estimator, Akash SDL v2.0 generator | AWS Cost & Usage Report (CUR) importer |
| **CLI (`@lemnis/lemniskit`)** | `init`, `validate`, `estimate`, `sdl`, `status`; `deploy` shows the plan until the bridge exists | Python/Rust/Go SDKs, Terraform provider |
| **Website & Web Console (`console/`)** | Website, estimator, whitepaper reader, demo console with sample data; then the same console on the live canisters | Live card checkout, real-time container log streaming |
| **Akash Execution** | SDL v2.0 with the price limit, enforcement in `compute`, and `akash-bridge` (not built yet) | Multi-provider automatic failover |

## 14.2 MVP System Architecture

*The target for launch. `akash-bridge` and everything to its right do not exist yet.*

```
 customer browser / CLI                   LEMNIS Operator Infra               Akash Network
┌────────────────────────┐   ICP calls   ┌───────────────────────────┐       ┌──────────────────┐
│ Website + Cloud Console│──────────────▶│  Protocol 28 (ICP)        │       │ Akash Console /  │
│ (ICP Asset Canister)   │               │  identity · compute ·     │◀─────▶│ Provider Market  │
├────────────────────────┤               │  billing · storage · db   │       │ (Docker + GPU)   │
│ lemniskit CLI / SDK    │──────────────▶│                           │       └────────┬─────────┘
└────────────────────────┘               └────────────▲──────────────┘                │
                                                      │ bridge principal              ▼
                                         ┌────────────┴──────────────┐       ┌──────────────────┐
                                         │ akash-bridge (stateless)  │──────▶│ Customer Service │
                                         │ holds Akash key / wallet  │       │ Public HTTPS URL │
                                         └───────────────────────────┘       └──────────────────┘
```

---

# SECTION 15: 12-MONTH ROADMAP

| Quarter | Budget | Milestone | Key Exit Criteria |
|---------|--------|-----------|-------------------|
| **Q1** | `$25,000` | **Tested Core + Estimator + Console + First Akash Deploys** | Protocol 28 canisters, SDK and CLI, website and demo console *(done)*; `akash-bridge`, a real container on Akash and an outside review *(open)* |
| **Q2** | `$45,000` | **Storage (IPFS/Storacha) + SDKs + Stripe/Stablecoin Top-Up** | Off-chain S3-compatible IPFS wrapper, Python/Rust SDKs, automated credit top-up, GitHub Action |
| **Q3** | `$60,000` | **Observability + Autoscaling + Chain-Key Bridge Pilot** | Streaming logs, Prometheus metrics, canary deploys, ICP Chain-Key ECDSA Cosmos tx signing |
| **Q4** | `$80,000` | **Enterprise GA + Audit + SNS Preparation** | Second Motoko review, OIDC/SAML federation, SOC 2 Type I, multi-region SLAs |

---

*Document Version: 3.2*  
*Last Updated: December 2026*  
*Platform: LEMNIS Decentralized Cloud*  
*Codebase: Protocol 28 + Lemniskit + Console*
