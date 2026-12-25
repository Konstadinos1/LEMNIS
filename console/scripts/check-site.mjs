#!/usr/bin/env node
/**
 * Compares a live copy of the website with your own build: npm run check:site <address>
 *
 * It does not take the site's word for anything. It downloads every file of your build from the address, the way a
 * browser does, and compares the bytes.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { get as getHttp } from 'node:http';
import { get as getHttps } from 'node:https';
import { join, relative, sep } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const DEFAULT_BUILD = join(import.meta.dirname, '../dist');
/** Two files that the web host reads but does not send, and one that macOS leaves behind. */
const NOT_ON_THE_SITE = ['_headers', '_redirects', '.DS_Store'];
/** Written by versionStamp.ts. */
const COMMIT_TAG = /<meta name="lemnis:commit" content="([0-9a-f]{40})">/;
const LOCAL_CHANGES_TAG = '<meta name="lemnis:local-changes"';
const SHORT_COMMIT_LENGTH = 7;
const TIMEOUT_MS = 30_000;

/** Something the person can put right. Shown without technical details. */
class Problem extends Error {}

/** @param {string | undefined} address */
function originOf(address) {
  if (!address) throw new Problem('Which address? The page "Check this site" has the full command.');
  const full = address.includes('://') ? address : `https://${address}`;
  if (!/^https?:/.test(full) || !URL.canParse(full)) throw new Problem(`"${address}" is not a web address.`);
  return new URL(full).origin; // without "/#/check" when it was copied from a browser
}

/** @param {string} page */
const commitIn = (page) => page.match(COMMIT_TAG)?.[1];

/** @param {string} folder */
function readBuild(folder) {
  if (!existsSync(join(folder, 'index.html'))) {
    throw new Problem('There is nothing to compare with yet. Build the site first:\n  npm ci\n  npm run build');
  }
  const page = readFileSync(join(folder, 'index.html'), 'utf8');
  const commit = commitIn(page);
  if (!commit) {
    throw new Problem('Your build does not know its version. Get the code with "git clone", not as a ZIP file, and build it again.');
  }
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !NOT_ON_THE_SITE.includes(entry.name))
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  return { commit, files, hasLocalChanges: page.includes(LOCAL_CHANGES_TAG) };
}

/**
 * Browsers know that every name below "localhost" is this computer. Most operating systems do not.
 * @type {import('node:net').LookupFunction}
 */
const toThisComputer = (_name, options, done) =>
  options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);

/** @param {Buffer} body @param {string | undefined} encoding */
function decompress(body, encoding) {
  if (encoding === 'br') return brotliDecompressSync(body);
  return encoding === 'gzip' ? gunzipSync(body) : body;
}

/**
 * @param {string} origin @param {string} path
 * @returns {Promise<{ status?: number, location?: string, body: Buffer }>}
 */
function download(origin, path) {
  const url = new URL(encodeURI(path), origin);
  const options = {
    headers: { 'accept-encoding': 'gzip, br' },
    timeout: TIMEOUT_MS,
    ...(url.hostname.endsWith('.localhost') && { lookup: toThisComputer }),
  };
  return new Promise((resolve, reject) => {
    /** @param {NodeJS.ErrnoException} error */
    const fail = (error) =>
      reject(new Problem(`Could not reach ${origin} (${error.code ?? error.message}). Is the address right, and are you online?`));
    const request = (url.protocol === 'https:' ? getHttps : getHttp)(url, options, (response) => {
      /** @type {Buffer[]} */
      const parts = [];
      response.on('data', (part) => parts.push(part)).on('error', fail);
      response.on('end', () => {
        const { statusCode: status, headers } = response;
        try {
          resolve({ status, location: headers.location, body: decompress(Buffer.concat(parts), headers['content-encoding']) });
        } catch {
          reject(new Problem(`${origin} sent a damaged answer. Please try again.`));
        }
      });
    });
    request.on('error', fail);
    request.on('timeout', () => request.destroy(new Error(`no answer within ${TIMEOUT_MS / 1000} seconds`)));
  });
}

/** Another version differs in most files. Naming them would only hide the reason. @param {string} origin @param {string} commit */
async function expectVersion(origin, commit) {
  const { status, location, body } = await download(origin, '');
  if (location) throw new Problem(`${origin} sends visitors on to ${location}. Check that address instead.`);
  if (status !== 200) throw new Problem(`${origin} answered with error ${status}.`);
  const online = commitIn(body.toString());
  if (!online) throw new Problem(`${origin} does not name its version, so it is not a current copy of the LEMNIS website.`);
  if (online === commit) return;
  throw new Problem(
    `This address serves version ${short(online)}, and your build is version ${short(commit)}. Build the version that is online:\n` +
      `  git fetch\n  git checkout ${online}\n  npm ci\n  npm run build`,
  );
}

/** @param {string} origin @param {string} folder @param {string} file */
async function compare(origin, folder, file) {
  const { status, body } = await download(origin, file === 'index.html' ? '' : file);
  if (body.equals(readFileSync(join(folder, file)))) return { file, result: 'identical' };
  if (status === 200) return { file, result: 'different' };
  return { file, result: status === 404 ? 'missing' : `error ${status}` };
}

/** @param {string} commit */
const short = (commit) => commit.slice(0, SHORT_COMMIT_LENGTH);

/** @param {string | undefined} address @param {string} [folder] */
async function checkSite(address, folder = DEFAULT_BUILD) {
  const origin = originOf(address);
  const { commit, files, hasLocalChanges } = readBuild(folder);
  await expectVersion(origin, commit);

  console.log(`Comparing ${origin} with your build of version ${short(commit)}.`);
  if (hasLocalChanges) console.log('Your build contains changes of your own, so it is not the public code.');
  const results = await Promise.all(files.map((file) => compare(origin, folder, file)));
  for (const { file, result } of results) console.log(`  ${result.padEnd('identical'.length)}  ${file}`);

  const expected = hasLocalChanges ? 'your build' : `the public code of version ${short(commit)}`;
  const deviations = results.filter(({ result }) => result !== 'identical').length;
  if (deviations > 0) throw new Problem(`${deviations} of ${files.length} files are not identical. This address does not serve ${expected}.`);
  console.log(`All ${files.length} files are identical. This address serves ${expected}.`);
}

try {
  await checkSite(process.argv[2], process.argv[3]);
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
