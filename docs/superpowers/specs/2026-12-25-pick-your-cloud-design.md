# Pick your cloud: comparing with Azure and Google too: Design

*Status: approved on 2026-12-25 ("Yes" to adding Azure and Google; "Pick your cloud"; "Say cloud bill") · Branch `claude/festive-clarke-qgqnna`*

---

## 1. Intent and why

LEMNIS is for companies whose cloud bill has outgrown their budget. Until now the calculator only
answered those on AWS. The owner asked whether the saving also holds against Azure and Google. It
does for web servers and H100 GPUs at pay-as-you-go prices, so visitors from all three clouds should
be able to see it for their own server.

## 2. Goals, non-goals, anti-goals

**Goals**

- A visitor picks AWS, Azure or Google, types the server name from their bill, and sees their saving.
- The full estimate, the demo console, the command line and the Akash file follow that choice.
- The price table compares all three clouds with LEMNIS at a glance.
- Every price has a source and a date, and a script that fetches it again.

**Non-goals (this round)**

- Azure's and Google's own container services (Container Apps, Cloud Run). Only AWS Fargate is
  covered, as before.
- Spot prices, 1-year plans, and discounts a company has negotiated.
- Other regions than the usual cheapest one in the US.

**Anti-goals: it fails, even if it works, when**

- the saving looks better than it is because we compared with an expensive server or traffic price;
- the headline says "half" and the page hides where that is not true;
- a server we have no price for gets a guessed one.

## 3. Constraints

- The estimate runs in the visitor's browser. Prices are part of the build, and the build stays the
  same on every computer.
- Numbers in the README, the price page and the whitepaper are checked against the estimator by a test.
- AWS results do not change.

## 4. Approaches

| | What it is | Trade-off |
|---|---|---|
| **A. Pick your cloud** *(picked by the owner)* | Choose AWS, Azure or Google and type the server from the bill. A table further down compares all three | The saving fits the visitor's own bill. Three lists of servers to keep up to date |
| B. All three side by side | Type CPU and memory, see four prices at once | Good for a quick look, but it matches nobody's bill, and there is no room for 3-year plans |

For what the file says there were two ways:

- **`today: { azure: D2as_v5 }`** (used). It extends what `lemnis.yaml` already has. Each service says
  where it runs, so one file can hold services from two clouds.
- One `cloud:` line for the whole file. Shorter, but a second rule to learn, and it breaks existing files.

## 5. Decided with the owner

1. Pick a cloud, then type the server. The saving, the bars and the sentence below follow.
2. The price table has a column for AWS, Azure, Google and LEMNIS.
3. The headline is "Cut your cloud bill in half." The page keeps saying when it does not hold.

## 6. The builder's calls

**The file**

- `today: { aws | azure | google: <server> }`, with exactly one cloud. `today: azure` alone means "the
  cheapest Azure server that fits", and is how a GPU service names its cloud. Without `today` the
  comparison stays with AWS.
- `usage.from_azure` and `usage.from_google` next to `from_aws`. They must match the service's cloud.
- Azure names work as people find them: `D2as_v5`, `D2as v5` or `Standard_D2as_v5`.

**The prices**

- The same rule for every cloud: the cheapest steady x86 server that fits, up to 64 vCPU, with disk
  and traffic. Regions `us-east-1`, East US and `us-central1`.
- The 3-year price is the cheapest commitment with nothing paid upfront. Where a cloud lists none, we
  say so and show no bar.
- Google lowers some prices by itself when a server runs all month. Our Google prices include that.
- Google sells one H100 only for up to seven days. The price is one eighth of its 8-GPU machine, as
  with the A100 on AWS.
- Disk is each cloud's cheapest SSD with about the same speed included: gp3, Premium SSD v2 and
  Hyperdisk Balanced.
- Traffic to the internet uses each cloud's cheapest standard way to send it. Data that LEMNIS would
  still read from the cloud uses the default price, which is higher at Google. Both are careful choices.
- Servers with a built-in data disk are left out, as on AWS: LEMNIS has nothing equal to offer.
- Sources: Microsoft's public price API; for Google a public list generated from Google's price API,
  because that API needs a key. A second public list checks both.

**The page**

- Switching clouds keeps disk and traffic, and remembers the server typed for each cloud.
- Every cloud's own words: "on demand" at AWS and Google, "pay as you go" at Azure.
- One new row in the price table, a server with a lot of memory, because Google beats our promise there.

**The programs on the blockchain**

- `awsHourlyMicroUsd` and `awsEquivalentMicroUsd` become `cloudHourlyMicroUsd` and
  `cloudEquivalentMicroUsd`. They will hold Azure and Google prices too. The programs are not online
  yet, so this is free now and would need a data migration later.

## 7. How we know it works

- Tests for each cloud: known servers, spellings, half-typed and unknown names, cheapest fit, traffic
  steps, GPUs, a missing 3-year price, and two clouds in one file.
- The published AWS numbers are still the same.
- The generated Azure and Google prices agree with a second public list.
- The real flows on a phone and a computer, with screenshots of every changed screen and a short
  video, reviewed before they are sent.
