# LEMNIS

**Move the Docker containers you run on AWS, Azure or Google Cloud to cheaper data centers, and cut that part of your bill by about half.**

[![ICP](https://img.shields.io/badge/Internet%20Computer-Protocol%2028-14171B)](https://internetcomputer.org)
[![Akash](https://img.shields.io/badge/Akash-Network-D84B1D)](https://akash.network)
[![License](https://img.shields.io/badge/License-Apache%202.0-137752.svg)](LICENSE)

> **In development.** The estimator, the command line tool and the demo console work today. LEMNIS cannot run your containers yet: the part that rents servers from Akash is designed, not built. Nobody outside the project has reviewed the code.

## What you would save

| Workload, per month | AWS | Azure | Google Cloud | LEMNIS estimate | Saved |
|---|---|---|---|---|---|
| Web API (2 vCPU, 8 GiB, 20 GiB disk) | $64.38 | $64.39 | $50.52 | $24.00 | 52% to 62% |
| Web API with 500 GiB of traffic (2 vCPU, 8 GiB, 20 GiB disk) | $100.38 | $96.39 | $76.02 | $24.00 | 68% to 76% |
| Service with a lot of memory (2 vCPU, 16 GiB, 20 GiB disk) | $84.09 | $84.10 | $67.59 | $39.36 | 41% to 53% |
| H100 inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $5,030.40 | $5,103.43 | $8,082.71 | $2,488.44 | 50% to 69% |
| A100 80GB inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $2,512.54 | $2,689.32 | $3,708.22 | $1,402.20 | 44% to 62% |

List prices without a contract: AWS (us-east-1, 2026-12-24), Azure (East US, 2026-12-25) and Google Cloud (us-central1, 2026-12-17). Akash prices checked 2026-12-24. LEMNIS numbers include our 20% markup and stay estimates until an Akash provider bids.

**When your cloud is the better choice:**

- **You can sign up for three years.** AWS is then cheaper for a service with a lot of memory, an H100 or an A100; Azure for a service with a lot of memory or an A100; Google Cloud for a small web API or a service with a lot of memory.
- **LEMNIS would save you less than half:** an A100 on AWS (44%), an A100 on Azure (47%) and a service with a lot of memory on Google Cloud (41%). It then runs only if a provider bids lower or you accept a smaller saving.
- **You store files.** 100 GiB costs $2.30 a month on Amazon S3 and about $114.31 on the Internet Computer.

[docs/PRICING.md](docs/PRICING.md) explains every number.

## Try it

You need Node.js 22 or newer.

```bash
npm install
npm run build
npm run dev:console
```

The website and the demo console open on http://localhost:5173. To estimate one of your own servers from the command line:

```bash
npm run -s lemniskit -- init shop --aws m7i.large
npm run -s lemniskit -- estimate
npm run -s lemniskit -- sdl -o deploy.yaml
```

The first command writes `lemnis.yaml`, which you can edit. For a server on another cloud, use `--azure D2as_v5` or `--google e2-standard-2`. The last one writes the file that Akash understands, with your price limit in it.

`npm test` compiles the five canisters and calls them as an owner, a stranger and someone who is not signed in. Then it tests the SDK, the command line tool and the website.

The website can run on the Internet Computer too, for about $0.70 a year. The page "Check this site" shows how to compare a live copy with this code. [docs/WEBSITE.md](docs/WEBSITE.md) explains both.

## How it works

1. You list your images, CPU and memory in one `lemnis.yaml` file.
2. LEMNIS sets your price limit: half of what your cloud charges for the same server, unless you choose another.
3. Data centers on the Akash marketplace bid. The best bid below your limit gets the job. If there is none, nothing runs.
4. Your account, your price limit and your billing live in five public programs (canisters) on the Internet Computer, together called Protocol 28.

```
 you ── lemnis.yaml ──▶ LEMNIS website, console or CLI
                              │
                              ▼
        Protocol 28: identity, compute, billing, storage, database
        (Internet Computer: who you are, your price limit, your bill)
                              │
                              ▼
        bridge to Akash (not built yet) ──▶ data centers run your containers
```

## What is in this repository

| Folder | What it is | State |
|---|---|---|
| [`protocol-28/`](protocol-28) | The five canisters, written in Motoko, and their tests | Built and tested, not launched |
| [`lemniskit/sdk/`](lemniskit/sdk) | Reads `lemnis.yaml`, knows the prices, estimates the saving, writes the Akash file | Works |
| [`lemniskit/cli/`](lemniskit/cli) | The `lemniskit` command | Works; `deploy` only shows the plan |
| [`console/`](console), [`icp.yaml`](icp.yaml) | Website, estimator, whitepaper and demo console, and how they get onto the Internet Computer | Works, with sample data |
| `akash-bridge` | Rents from Akash and reports prices back | Not built |

## Documentation

- [Whitepaper](docs/ARCHITECTURE.md): the whole design, and which parts exist
- [Prices](docs/PRICING.md): where each number comes from
- [Security](docs/SECURITY.md): what the canisters prevent, and what they cannot hide
- [Website](docs/WEBSITE.md): how to put it on the Internet Computer, keep it there and check it
- [Governance](docs/GOVERNANCE.md): who can change the rules, now and later
- [Roadmap](docs/ROADMAP.md)

## License

Apache 2.0, see [LICENSE](LICENSE).
