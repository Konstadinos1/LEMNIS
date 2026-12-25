# The website on the Internet Computer

The website in [`console/`](../console) can run on the Internet Computer, a network of independent data centers that run programs together. Visitors notice no difference: it opens in any browser, without a wallet or an account. What changes is who has to be trusted. No single operator of the network can change the site or delete it, and anyone can compare what is online with this code.

[`icp.yaml`](../icp.yaml) describes the site. The program that sends the files to visitors is the official [static-site program](https://github.com/dfinity/certified-assets) of the DFINITY Foundation, which also makes the command `icp` used below.

| What it costs | |
|---|---|
| Putting the site online | about $0.70, once |
| Keeping it online | about $0.70 a year |
| Each new version | less than a cent |
| Visitors | nothing |

*Measured with this site on a private network on 2026-12-25, at $1.352 per trillion cycles. Cycles are the credit that the network uses up. The price is from DFINITY's [guide](https://github.com/dfinity/icp-cli/blob/main/docs/guides/tokens-and-cycles.md).*

## Put it online

You need [Node.js](https://nodejs.org) 22 or newer and [Git](https://git-scm.com). On Windows, use the "Git Bash" window that Git installs. If a command cannot ask its question there, write `winpty icp.cmd` instead of `icp`.

**1. Get the command and the code.** If npm says that it has no permission on a Mac or Linux, put `sudo` in front. `icp` sends anonymous usage data to DFINITY; `icp settings telemetry false` turns that off.

```bash
npm install --global @icp-sdk/icp-cli
```

```bash
git clone https://github.com/Konstadinos1/LEMNIS && cd LEMNIS
```

**2. Make the owner's key.** The first command shows 24 words. Write them on paper and show them to nobody: whoever has them owns the site, and if your computer breaks, they are the only way back. If a Linux computer has no place to keep the key, add `--storage password`.

```bash
icp identity new lemnis-owner
```

```bash
icp identity default lemnis-owner
```

**3. Buy the credit.** You see what you get, and pay by card on a web page. [CyclePay](https://www.cyclepay.org), a service of the DFINITY Foundation, handles the payment. $5 buys about 3.4 trillion cycles. The site gets two trillion, which last two to three years, and the rest stays in your account for later.

```bash
icp cycles buy --amount 5 -n ic
```

**4. Put the site online.** This builds it, uploads it and shows its address, `https://<site ID>.icp.net`.

```bash
icp deploy website -e ic
```

It also writes the ID of the site into `.icp/data/mappings/ic.ids.json`. The ID is public. Keep the file for step 7.

## Let GitHub publish every merge

GitHub uses a second key. It can change the files of the site and nothing else. It cannot replace the program, name another owner or stop the site.

**5. Make the key and allow it to upload.**

```bash
icp identity new lemnis-publisher --storage plaintext
```

```bash
icp canister call website authorize "(principal \"$(icp identity principal --identity lemnis-publisher)\")" -e ic
```

**6. Give the key to GitHub.** Open the repository's *Settings → Environments → New environment* and name it `website`. Under *Deployment branches and tags*, allow only `main`. Then add an environment secret named `ICP_PUBLISH_KEY`. Its value is everything that this command prints, with the BEGIN and END lines:

```bash
icp identity export lemnis-publisher
```

Now delete the key from your computer. You can always make a new one.

```bash
icp identity delete lemnis-publisher
```

**7. Put the ID from step 4 into the code.** Send the file to GitHub, open the pull request that GitHub offers, and merge it.

```bash
git switch -c website-id && git add .icp/data && git commit -m "chore: record the ID of the website" && git push -u origin website-id
```

From then on, every merge publishes the site once all tests have passed. It uploads the same files that have just worked on a private network ([`build.yml`](../.github/workflows/build.yml)). The copy on Vercel stays online and links to this one, until you switch it off there.

One change needs your own key: when `icp.yaml` names a newer static-site program, repeat step 4 after the merge.

## Keep it online

The commands from here on need the newest code, in the folder from step 1:

```bash
git switch main && git pull
```

Look once a year. `Cycles` divided by `Idle cycles burned per day` is the number of days left.

```bash
icp canister status website -e ic
```

With less than 30 days left, the site stops answering until you add credit. At zero, the network deletes the files and forgets who may upload. The address stays yours: add credit and repeat steps 4 to 6. This adds about two years:

```bash
icp canister top-up website --amount 1T -e ic
```

## When something goes wrong

**A bad version is online.** Revert it on GitHub. The merge publishes the earlier state again.

**The upload key leaked.** See who may upload, and take the permission back. Then repeat steps 4 to 6, which puts your own files back.

```bash
icp canister call website list_authorized '()' -e ic
```

```bash
icp canister call website deauthorize '(principal "<ID from the list>")' -e ic
```

**The site has to go offline.** `start` instead of `stop` brings it back.

```bash
icp canister stop website -e ic
```

**Your computer broke.** Install `icp` on another one and type in your 24 words.

```bash
icp identity import lemnis-owner --read-seed-phrase
```

**Someone else has your 24 words.** Make a new key and hand the site over to it at once. `icp identity list` shows the IDs of both keys.

```bash
icp identity new lemnis-owner-2
```

```bash
icp canister settings update website --add-controller <ID of the new key> -e ic
```

```bash
icp identity default lemnis-owner-2
```

```bash
icp canister settings update website --remove-controller <ID of the old key> -e ic
```

## Check what is online

The page "Check this site" names the version you are reading and has the commands. The last one downloads every file of your own build from the site, as a browser would, and compares it:

```bash
npm run check:site https://<site ID>.icp.net
```

You can also leave our code out of it. DFINITY's tool computes one fingerprint for the whole site, including files that no page uses, and the network reports the fingerprint of what it holds. Build the version you want to check, install [Rust](https://rustup.rs), and compare the two lines:

```bash
cargo install --git https://github.com/dfinity/certified-assets --tag v1.1.0 --locked state-hash-cli
```

```bash
state-hash ./console/dist
```

```bash
icp canister call <site ID> state_hash '()' -n ic -o hex | tail -c 65
```

[SECURITY.md](SECURITY.md#4-the-website) says what this protects against, and what it does not.

## Try it on a private network

This runs a small Internet Computer on your own computer, free of charge. On Windows it needs Docker Desktop. The site opens at `http://website.local.localhost:8000`.

```bash
icp network start --background
```

```bash
icp deploy
```

```bash
icp network stop
```

## Your own address

An address such as `lemnis.cloud` works too, once you own the domain. DFINITY's [guide](https://docs.internetcomputer.org/guides/frontends/custom-domains/) describes the steps.
