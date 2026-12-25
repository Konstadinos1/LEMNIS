# LEMNIS security

LEMNIS is in development and holds no customer data yet. This page says what the code prevents today, what it does not, and what has to happen before launch.

## 1. What the canisters prevent

The tests in `protocol-28/tests/` compile each canister, load the real program and call it as its owner, a stranger, the administrator and someone without an identity.

| Canister | Protection |
|---|---|
| All five | Refuse callers without an identity on every change and every private read. Keep their data across upgrades. |
| `identity` | Only owners change who is in an organization. The last owner cannot leave, and nobody but the founder can remove the founder. An invite code works once, for ten minutes, and only while the person who made it is still an owner. |
| `compute` | Refuses a price limit above half of the price at the customer's cloud unless the customer accepts a smaller saving, and any lease above the limit. Only the bridge and the administrator can report on a deployment. A closed or failed deployment cannot come back and cost money. |
| `billing` | Only programs on a public list can charge an account; the list starts empty. The same usage report is charged once, and the same payment credited once. Credit never goes below zero. The markup cannot go above 25%. |
| `storage` | Buckets are private until their owner opens them. No crafted name reaches another bucket. At most 2 MiB per object and 64 MiB per bucket. |
| `database` | Only the owner of a table can change it. Others cannot read it, except the administrator for support. |

## 2. Known gaps

- **No outside expert has reviewed the code**, and the five canisters do not run on the public network yet.
- **The operator controls the canisters.** They can read what the canisters store and replace their code. [GOVERNANCE.md](GOVERNANCE.md) describes how a DAO takes this over later.
- **Limits count per account, and anyone can make many accounts.** Before launch, storing data and asking for deployments has to require credit.
- **`database` limits the number and length of fields**, not the total size of a table.
- **Team roles only count inside `identity`.** A deployment, bucket or account still belongs to one person.
- **`compute` takes the cloud price from the request.** A wrong price weakens that customer's own limit, nobody else's.
- **`billing` remembers which payments it credited**, but not who did it or when.

## 3. Secrets

- **Canisters cannot keep secrets.** The companies that run Internet Computer nodes can read a canister's memory. Never store passwords, keys or personal data there.
- **Akash providers can read your container.** They run the server, so they can see its memory and environment variables. Use `env` in `lemnis.yaml` for ordinary settings only; `lemniskit validate` warns about names that look like secrets. Let your container fetch real secrets from your own vault when it starts, or choose a provider with confidential computing.
- **Your `lemnis.yaml` stays in your browser.** The estimator and the demo console send it nowhere, and the website loads nothing from other companies.
- **The key to LEMNIS's Akash wallet stays with the bridge**, outside the Internet Computer and outside git. Later the canisters are meant to sign themselves, with a key that nobody holds (Chain-Key ECDSA).

## 4. The website

The website sends nothing about its visitors anywhere. The demo console keeps its sample data in the visitor's own browser. On the Internet Computer ([WEBSITE.md](WEBSITE.md)):

- **The network signs every file**, and the server behind `icp.net` checks the signature before it passes a file on. Visitors have to trust that server: whoever runs it could block the site, or change it on the way. The `raw` form of the address skips the check, so never link to it.
- **Pages may load nothing from other addresses**, and no other site may show them in a frame. The browser enforces this, on this copy only (`console/public/_headers`).
- **The owner's key controls the site** and stays on the owner's computer. The key on GitHub can only change the files of the site. We tried to make it add an owner, allow another uploader, and stop, delete or replace the program: all refused.
- **Anyone who can merge to `main` can change the site.** "Check this site" shows which public version is online. It does not say whether that version is good.

## 5. Target design

1. **Network:** certified HTTPS straight from the Internet Computer, with an optional firewall in front for customers who need one.
2. **Identity:** Internet Identity in the browser, a local key file for the command line. *Not built yet.*
3. **Permission:** ownership checks in every canister *(built)* and team roles across all of them *(not built yet)*.
4. **Encryption:** TLS on every connection, and encryption on the customer's side for anything sensitive.
5. **Isolation:** WebAssembly on the Internet Computer, containers on Akash.

## 6. Reviews and certificates

LEMNIS holds none of these today.

| What | When |
|---|---|
| Review of the canisters by an outside security expert | Before customers' money or data go in |
| Choosing the region of a deployment (`region`), for GDPR | Q1 Year 1, in progress |
| SOC 2 Type I | Q4 Year 1 |
| SOC 2 Type II and ISO 27001 | Year 2 |

## 7. Report a problem

Please write to `security@lemnis.cloud` and do not open a public issue.

*The [whitepaper](ARCHITECTURE.md#section-12-security-confidentiality--compliance) has the full security design.*
