# LEMNIS Roadmap

## 12-Month Plan

```
Q1 ─────────────► Q2 ─────────────► Q3 ─────────────► Q4
   Core & MVP       Storage+SDKs      Observability     Enterprise GA
   $25K             $45K              $60K              $80K
```

---

## Q1: Foundation & MVP ($25K)

### Done
- [x] Five Protocol 28 canisters (`identity`, `compute`, `storage`, `database`, `billing`): price limit, private storage, invite codes, and data that survives upgrades
- [x] Tests that compile the canisters and call the real programs as owner, stranger, administrator and without an identity
- [x] `@lemnis/sdk`: checks `lemnis.yaml`, estimates the saving from prices with named sources, writes the Akash file
- [x] `lemniskit`: `init` from the AWS, Azure or Google Cloud server you run today, `validate`, `estimate`, `sdl`, `status`; `deploy` shows the plan
- [x] `console/`: website, estimator, whitepaper reader, and a demo console with sample data
- [x] Whitepaper v3.2: every price has a source, and plans are kept apart from what exists
- [x] The Internet Computer can serve the website, and anyone can compare a live copy with the public code ([how](WEBSITE.md))

### Before the first customers
- [ ] `compute` stores everything a container needs (ports, environment, command, GPU model) and tells the bridge what is waiting
- [ ] `akash-bridge` connected to Akash
- [ ] A real container on Akash with a public HTTPS address
- [ ] Sign-in with Internet Identity, and the console on the live canisters instead of sample data
- [ ] Review of the canisters by an outside security expert
- [ ] Canisters on the public network, a domain, and the first 5 beta customers

---

## Q2: Bulk Storage, Payments & Multi-Language SDKs ($45K)

- [ ] IPFS / Storacha bucket integration + S3-compatible API wrapper, once its prices are checked
- [ ] Automated Stripe / USDC prepaid credit top-up
- [ ] AWS Cost & Usage Report (CUR) importer for instant bill-wide estimates
- [ ] Python & Rust SDKs
- [ ] GitHub Actions `lemnis/deploy-action@v1` & Terraform provider

---

## Q3: Observability, Autoscaling & Chain-Key Bridge ($60K)

- [ ] Streaming container logs & Prometheus metrics
- [ ] Alerting engine & dashboard builder
- [ ] Akash autoscaling, canary & blue/green automated rollouts
- [ ] ICP Chain-Key ECDSA (`sign_with_ecdsa`) Cosmos/Akash signing pilot

---

## Q4: Enterprise & GA ($80K)

- [ ] Second security review of the Protocol 28 canisters, before LEMNIS opens to everyone
- [ ] OIDC/SAML enterprise federation & custom IAM policies
- [ ] SOC 2 Type I certification
- [ ] Multi-region provider failover & SLA tiers (99.9%)
- [ ] ICP SNS DAO governance transition (post-PMF)

---

*See [ARCHITECTURE.md](ARCHITECTURE.md#section-15-12-month-roadmap) for full roadmap details.*
