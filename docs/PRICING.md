# LEMNIS prices

LEMNIS is not open for customers yet. This page shows what the estimator says and where each number comes from, so you can check it.

## Examples

| Workload | AWS on demand, per month | AWS 3-year plan | LEMNIS estimate | Saved vs on demand |
|---|---|---|---|---|
| Web API (2 vCPU, 8 GiB, 20 GiB disk) | $64.38 | $28.61 | $24.00 | 62% |
| Web API with 500 GiB of traffic (2 vCPU, 8 GiB, 20 GiB disk) | $100.38 | $64.61 | $24.00 | 76% |
| Worker on AWS Fargate (2 vCPU, 4 GiB, 20 GiB disk) | $72.08 | $39.64 | $16.32 | 77% |
| H100 inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $5,030.40 | $2,177.68 | $2,488.44 | 50% |
| A100 80GB inference (1 GPU, 8 vCPU, 32 GiB, 100 GiB disk) | $2,512.54 | $1,077.25 | $1,402.20 | 44% |

AWS list prices for Linux in us-east-1, published 2026-12-24. Akash prices checked 2026-12-24. One month is 730 hours, and LEMNIS numbers include our 20% markup. The estimator computes this table, and a test fails when the two disagree.

- **LEMNIS numbers are estimates.** They become prices only when an Akash provider bids.
- **The AWS side is the cheapest server that fits**, so the comparison does not flatter us. Bursting (`t3`) and ARM servers are left out, because they behave differently or need another image. Tell the estimator which server you run today, and it compares with that one: against an `m7i.large` ($75.18 a month) the same web API saves 68%.
- **The 3-year plan** is AWS's cheapest commitment with nothing paid upfront.
- **AWS rents A100s only eight at a time.** The table shows one eighth of that machine.

## When AWS is cheaper

- **You can commit for three years.** AWS then rents an H100 for about 13% less than LEMNIS. For the small web API our saving shrinks from 62% to 16%.
- **You need an A100.** At typical Akash prices it saves 44%. That is below our promise of half, so LEMNIS runs it only if a provider bids lower or you accept a smaller saving.
- **Your server is very small.** A `t3.micro` with a 20 GiB disk costs $9.19 a month. LEMNIS would cost $10.56.
- **You store files.** 100 GiB costs $2.30 a month on Amazon S3 and about $114.31 in a canister on the Internet Computer. LEMNIS does not sell file storage.
- **Your containers read a lot from a database or bucket that stays on AWS.** AWS charges for data that leaves it. The estimator adds that cost to the LEMNIS side.

## Where the numbers come from

| Number | Value | Source |
|---|---|---|
| AWS servers, GPUs, Fargate, disks, traffic | About 300 server types | Amazon's official price list. `npm run prices:refresh -w @lemnis/sdk` downloads it again |
| Traffic out of AWS | 100 GiB a month free, then $0.09 per GiB and less from 10 TiB | The same list |
| Akash processor, memory, disk | $1.60 per vCPU, $0.80 per GiB of memory and $0.02 per GiB of disk a month, times 2 | [Defaults in Akash's provider software](https://github.com/akash-network/helm-charts/blob/main/charts/akash-provider/scripts/price_script_generic.sh). We double them, because providers set their own prices |
| Akash traffic | $0 | The same defaults have no price for it |
| H100 on Akash | $2.73 an hour on average, offers from $2.55 to $3.16 | [Akash price page](https://akash.network/pricing/gpus/h100/), [Akash blog](https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/) |
| A100 80GB on Akash | $1.49 an hour on average, lowest $1.07 | [Akash blog](https://akash.network/the-bid/h100-rental-price-2026-cost-per-hour/), [computeprices.com](https://computeprices.com/providers/akash) |
| Storage on the Internet Computer | 317,500 cycles per GiB and second, about $1.14 per GiB a month | [Fee table of the Internet Computer](https://github.com/dfinity/ic/blob/master/rs/config/src/subnet_config.rs), for a 13-node subnet |
| Cycles | About $1.37 per trillion (1 XDR) | [Internet Computer documentation](https://docs.internetcomputer.org/references/cycle-costs/) |

## Your price limit

```
price limit = half of what AWS charges for the same server on demand, without traffic
highest bid = price limit ÷ 1.20
you pay     = provider's bid × 1.20
```

For the web API on an `m7i.large`: AWS charges $75.18, so your limit is $37.59 and a provider may bid up to $31.32. We expect about $20.00, which makes $24.00 for you.

- Set `max_monthly_price` in `lemnis.yaml` to choose another limit for a service.
- The `compute` canister refuses a limit above half of the AWS price unless you accept a smaller saving, and refuses any lease above your limit.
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
