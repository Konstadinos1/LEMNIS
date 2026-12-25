# The LEMNIS website on the Internet Computer: Design

*Status: approved on 2026-12-25 ("yes, build the read-only version first") · Branch `claude/festive-clarke-qgqnna`*

---

## 1. Intent and why

LEMNIS asks companies to trust a cloud that is run by a public blockchain and a marketplace. Its
own website runs on ordinary web hosting. We move that same website onto the Internet Computer, so
that LEMNIS runs on what it sells and a visitor can check it instead of believing it.

*"Show customers that LEMNIS runs on what it sells" is my reading of "let's make it using the
blockchain tech". The owner approved the design with that reading in it.*

## 2. Goals, non-goals, anti-goals

**Goals**

- The website opens like any other website: a normal link, no wallet, no crypto, no plug-in.
- A "Check this site" link on every page shows which version of the public code is running and how
  to confirm it.
- The owner stays the owner. The key that controls the site never leaves their computer.
- New versions go online after each merge, with a second key that can only upload pages.
- Everything is tried on a private copy of the blockchain before the owner pays anything.

**Non-goals (this round)**

- Sign-in, accounts, payments, or real data in the demo console.
- Putting the five Protocol 28 programs online.
- An own web address such as `lemnis.cloud`. It works later if the owner has the domain.

**Anti-goals: it fails, even if it works, when**

- the page claims to have checked itself. A page can say anything about itself;
- someone who gets hold of the upload key can take the site away from the owner;
- the old site disappears before the owner is happy with the new one.

## 3. Constraints

- The published site must be rebuildable byte for byte from the public code, or nobody can check it.
- The owner pays with a card. About $5 covers setup and at least two years (an estimate: ~$0.69 to
  create the site and well under $1 a year to keep it, at prices from 2026-12-23).
- No secrets in the repository or in chat. The owner creates both keys and stores them themselves.
- Nothing is deployed to the real network, and no repository setting changes, without the owner.

## 4. Approaches

| | What it is | Trade-off |
|---|---|---|
| **A. Read-only site** *(picked by the owner)* | The current website, demo and calculator, served by the blockchain. Nothing of the visitor's is stored | Small and cheap, and no customer data is at risk. The demo console stays a demo |
| B. Site with sign-in | The same, plus real accounts kept by the `identity` program | Shows more of the product, but puts our own programs online before an outside security review, and lost accounts become our problem. Left for later |

For the program that serves the pages there were two ways:

- **The current official static-site program** (used). It signs every response, reads a plain
  headers file, publishes one fingerprint for everything it serves, and accepts an upload-only key.
- The older asset program that `dfx.json` still names. Its makers now recommend the one above.

## 5. Decided with the owner

1. Move the existing website. There is no second website.
2. "Check this site" is on every page, also in the demo console.
3. The owner goes live by running a few commands we give them.
4. A second key, which can only upload new versions, publishes after each merge.
5. Vercel keeps running until the owner is happy with the new site.
6. Read-only. Sign-in comes later.

## 6. The builder's calls

- **One build, two homes.** Vercel and the Internet Computer serve the same files. The page finds
  out where it is from the cookie that the static-site program adds to every page.
- **The version is in the page source**, as `<meta>` tags written by the build: the commit, its
  date, and a warning when the build contains changes that are not in the public code.
- **`npm run check:site -- <address>`** rebuilds nothing and trusts nothing the site says. It
  downloads every file and compares it with your own build. The page explains the four commands.
- **No "verified" badge.** The page says that it cannot vouch for itself, and links to the site's
  public record.
- **Publishing sits behind the tests** in the existing workflow. It does nothing until the owner has
  put the site online and its address is in the repository.
- **Every pull request puts the site on a throwaway test network** and compares it with the build, so
  a broken configuration is found before it is merged.
- **Browser protections** (what the page may load, who may embed it) are set in one file. An own
  "page not found" page leads back to the site.
- **`dfx.json` loses its `console` entry.** `icp.yaml` replaces it. The five programs stay.

## 7. How we know it works

- On a private test network: every page on a computer and a phone, the error pages, a second release
  with the upload-only key, a stranger's upload refused, and an upload key that cannot take over.
- `check:site` passes on the real build and names the file when one is changed.
- Two fresh copies of the code build identical files.
- All existing test suites still pass.
- Screenshots of every changed screen and a short video, reviewed before they are sent.
