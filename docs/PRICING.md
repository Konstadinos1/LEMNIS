# LEMNIS prices

LEMNIS is not open for customers yet. This page shows what the estimator says and where each number comes from, so you can check it.

## Examples

| Workload, per month | AWS | Azure | Google Cloud | LEMNIS estimate | Saved |
|---|---|---|---|---|---|
| Web API (2 vCPU, 8 GiB, 20 GiB disk) | $64.38 | $64.39 | $50.52 | $24.00 | 52% to 62% |
| Web API with 500 GiB of traffic (2 vCPU, 8 GiB, 20 GiB disk) | $100.38 | $96.39 | $76.02 | $24.00 | 68% to 76% |
| Service with a lot of memory (2 vCPU, 16 GiB, 20 GiB disk) | $84.09 | $84.10 | $67.59 | $39.36 | 41% to 53% |
| H100 inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $5,030.40 | $5,103.43 | $8,082.71 | $2,488.44 | 50% to 69% |
| A100 80GB inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $2,512.54 | $2,689.32 | $3,708.22 | $1,402.20 | 44% to 62% |

List prices without a contract: AWS (us-east-1, 2026-12-24), Azure (East US, 2026-12-25) and Google Cloud (us-central1, 2026-12-17). Akash prices checked 2026-12-24. One month is 730 hours, and LEMNIS numbers include our 20% markup. The estimator computes the tables on this page, and a test fails when the two disagree.

- **LEMNIS numbers are estimates.** They become prices only when an Akash provider bids.
- **The cloud side is the cheapest server that fits**, so the comparison does not flatter us. Servers that slow down under steady load (`t3`, `B2ms`, `e2-medium`) and ARM servers are left out, because they behave differently or need another image. Tell the estimator which server you run today, and it compares with that one: against an `m7i.large` ($75.18 a month) the same web API saves 68%.
- **Some GPUs come only in large machines.** AWS rents A100s eight at a time. Google Cloud rents a single H100 for seven days at most, and otherwise eight at a time. The table then shows one eighth of the machine.
- **Containers on AWS Fargate cost more than servers.** A worker with 2 vCPU, 4 GiB of memory and a 20 GiB disk is $72.08 a month there and about $16.32 with LEMNIS, 77% less. Azure Container Apps and Google Cloud Run are not compared yet.

## When your cloud is cheaper

**You can sign up for three years.** AWS is then cheaper for a service with a lot of memory, an H100 or an A100; Azure for a service with a lot of memory or an A100; Google Cloud for a small web API or a service with a lot of memory.

| Workload, per month | AWS, 3 years | Azure, 3 years | Google Cloud, 3 years | LEMNIS, no contract |
|---|---|---|---|---|
| Web API | $28.61 | $26.41 | $23.61 | $24.00 |
| Web API with 500 GiB of traffic | $64.61 | $58.41 | $49.11 | $24.00 |
| Service with a lot of memory | $37.37 | $32.94 | $31.30 | $39.36 |
| H100 inference | $2,177.68 | $2,810.50 | $3,554.37 | $2,488.44 |
| A100 80GB inference | $1,077.25 | $1,003.06 | unknown | $1,402.20 |

This is each cloud's cheapest 3-year commitment with nothing paid upfront. At Azure that is a reservation, or the savings plan for older servers such as the `D2s_v3`, which Microsoft [no longer sells reservations for](https://learn.microsoft.com/en-us/azure/cost-management-billing/reservations/manage-legacy-vm-reservations-after-july-1-2026). "Unknown" means that our price list has none, not that the cloud has none, so ask for one before you decide.

- **LEMNIS would save you less than half:** an A100 on AWS (44%), an A100 on Azure (47%) and a service with a lot of memory on Google Cloud (41%). That is below our promise, so LEMNIS runs it only if a provider bids lower or you accept a smaller saving.
- **Your small server is on Google Cloud.** The web API above costs $50.52 there, so your limit is $25.26, and we expect $24.00. A provider that asks 6% more than we expect is already too expensive.
- **Your server is very small.** With a 20 GiB disk you pay $9.19 a month for an AWS `t3.micro`, $8.47 for an Azure `B2ats_v2` and $7.71 for a Google Cloud `e2-micro`. LEMNIS would cost $10.56.
- **You store files.** 100 GiB costs $2.30 a month on Amazon S3 and about $114.31 in a canister on the Internet Computer. LEMNIS does not sell file storage.
- **Your containers read a lot from a database or bucket that stays with your cloud.** It charges for data that leaves it. The estimator adds that cost to the LEMNIS side.

## Where the numbers come from

Server and GPU prices are downloaded by a script for each cloud. `npm run prices:refresh -w @lemnis/sdk` runs all three again.

| Number | Value | Source |
|---|---|---|
| AWS servers, GPUs, Fargate, disks, traffic | About 300 server types | Amazon's official price list |
| Azure servers, GPUs, disks, traffic | About 380 sizes | [Microsoft's official price list](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices). It does not say how big a server is, so processors and memory come from the public lists of [SkyPilot](https://github.com/skypilot-org/skypilot-catalog) and [Kubernetes](https://github.com/kubernetes/autoscaler/blob/master/cluster-autoscaler/cloudprovider/azure/azure_instance_types.go). About 50 new servers that are on neither yet, such as the `D2s_v7`, are left out |
| Google Cloud servers and GPUs | About 280 machine types | [A public list](https://github.com/Cyclenerd/google-cloud-pricing-cost-calculator) generated from Google's price API. The script compares it with SkyPilot's. For the new C4D machines, public lists differ by up to 3% |
| Traffic to the internet | AWS: 100 GiB a month free, then $0.09 per GiB. Azure: 100 GiB free, then $0.08. Google Cloud: 200 GiB free, then $0.085. Less for very large amounts | Amazon's and Microsoft's price lists, [Google Cloud](https://cloud.google.com/network-tiers/pricing). At Azure and Google Cloud this is the cheaper of two routes |
| Data LEMNIS would still read from your cloud | AWS $0.09 per GiB, Azure $0.087, Google Cloud $0.12, nothing free | The same sources, at the default route |
| Disk | AWS $0.08 per GiB a month, Azure $0.0803, Google Cloud $0.08 | The cheapest SSD of each: gp3, Premium SSD v2, [Hyperdisk Balanced](https://cloud.google.com/compute/disks-image-pricing) |
| Akash processor, memory, disk | $1.60 per vCPU, $0.80 per GiB of memory and $0.02 per GiB of disk a month, times 2 | [Defaults in Akash's provider software](https://github.com/akash-network/helm-charts/blob/main/charts/akash-provider/scripts/price_script_generic.sh). We double them, because providers set their own prices |
| Akash traffic | $0 | The same defaults have no price for it |
| H100 on Akash | $2.73 an hour on average, offers from $2.55 to $3.16 | [Akash price page](https://akash.network/pricing/gpus/h100/), [Akash blog](https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/) |
| A100 80GB on Akash | $1.49 an hour on average, lowest $1.07 | [Akash blog](https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/), [computeprices.com](https://computeprices.com/providers/akash) |
| Storage on the Internet Computer | 317,500 cycles per GiB and second, about $1.14 per GiB a month | [Fee table of the Internet Computer](https://github.com/dfinity/ic/blob/master/rs/config/src/subnet_config.rs), for a 13-node subnet |
| Cycles | About $1.37 per trillion (1 XDR) | [Internet Computer documentation](https://docs.internetcomputer.org/references/cycle-costs/) |

## Your price limit

```
price limit = half of what your cloud charges for the same server without a contract, traffic left out
highest bid = price limit ÷ 1.20
you pay     = provider's bid × 1.20
```

For the web API on an `m7i.large`: AWS charges $75.18, so your limit is $37.59 and a provider may bid up to $31.32. We expect about $20.00, which makes $24.00 for you.

- Set `max_monthly_price` in `lemnis.yaml` to choose another limit for a service.
- The `compute` canister refuses a limit above half of the cloud price unless you accept a smaller saving, and refuses any lease above your limit.
- The `billing` canister refuses a markup above 25%.
- If nobody bids below your limit, nothing runs and nothing is charged.

## Planned plans

Not on sale yet, and the prices can still change. Cycles pay for programs on the Internet Computer.

| Plan | Price a month | Cycles | Compute credit |
|---|---|---|---|
| Free | $0 | 100 billion (about $0.14) | $2 to try Akash |
| Indie | $9 | 5 trillion (about $6.85) | $9 |
| Pro | $29 | 20 trillion (about $27.40) | $29 |
| Team | $99 | 100 trillion (about $137.00) | $99 |

## Paying

The plan is prepaid credit in US dollars, so customers need no crypto wallet. `billing` already keeps this credit to a millionth of a dollar and never charges the same usage report twice, but there is no checkout yet: only the platform operator can add credit. Cycles can be deposited directly.
