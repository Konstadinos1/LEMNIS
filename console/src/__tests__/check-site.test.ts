// @vitest-environment node
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const COMMAND = join(import.meta.dirname, '../../scripts/check-site.mjs');
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const NEWER_COMMIT = 'fedcba9876543210fedcba9876543210fedcba98';

const page = (commit?: string, extra = '') =>
  `<!doctype html><head>${commit ? `<meta name="lemnis:commit" content="${commit}">` : ''}${extra}</head>`;
const LOCAL_CHANGES = '<meta name="lemnis:local-changes" content="true">';

type Files = Record<string, string>;
const SITE: Files = {
  'index.html': page(COMMIT),
  '404.html': 'Page not found',
  'assets/app-1a2b.js': 'console.log("LEMNIS")',
  'fonts/text.woff2': 'font \u0000\u0001',
};
const BUILD: Files = { ...SITE, _headers: '/*\n  X-Content-Type-Options: nosniff' };

let folder: string;
let servers: Server[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lemnis-check-'));
  servers = [];
});
afterEach(() => {
  servers.forEach((server) => server.close());
  rmSync(folder, { recursive: true, force: true });
});

const build = (files: Files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
};

/** A web server on this computer. `compressed` is what it sends to visitors who accept compressed files, as browsers do. */
const serve = async (files: Files, compressed: Files = files) => {
  const server = createServer((request, response) => {
    const name = request.url === '/' ? 'index.html' : request.url!.slice(1);
    const accepts = String(request.headers['accept-encoding']).includes('br');
    const text = (accepts ? compressed : files)[name];
    if (text === undefined) response.writeHead(404).end('Not found');
    else if (accepts) response.writeHead(200, { 'content-encoding': 'br' }).end(brotliCompressSync(text));
    else response.end(text);
  });
  return listen(server);
};
const listen = async (server: Server) => {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const check = (...args: string[]) =>
  new Promise<{ code: number | null; output: string }>((done) => {
    const child = spawn(process.execPath, [COMMAND, ...args]);
    let output = '';
    child.stdout.on('data', (text) => (output += text));
    child.stderr.on('data', (text) => (output += text));
    child.on('close', (code) => done({ code, output }));
  });

describe('comparing a site with a build', () => {
  it('confirms a copy with identical files', async () => {
    build(BUILD);
    const { code, output } = await check(await serve(SITE), folder);
    expect(output).toMatch(/All 4 files are identical/);
    expect(output).toContain(COMMIT.slice(0, 7));
    expect(code).toBe(0);
  });

  it('takes the address as copied from a browser, and the name of a test network', async () => {
    build(BUILD);
    const address = await serve(SITE);
    expect((await check(`${address}/#/check`, folder)).code).toBe(0);
    expect((await check(address.replace('127.0.0.1', 'website.local.localhost'), folder)).code).toBe(0);
  });

  it('names the files that are different or missing', async () => {
    build(BUILD);
    const { 'fonts/text.woff2': _, ...withoutFont } = SITE;
    const { code, output } = await check(await serve({ ...withoutFont, 'assets/app-1a2b.js': 'console.log("lemnis")' }), folder);
    expect(output).toMatch(/different +assets\/app-1a2b\.js/);
    expect(output).toMatch(/missing +fonts\/text\.woff2/);
    expect(output).toMatch(/2 of 4 files/);
    expect(output).not.toMatch(/All \d/);
    expect(code).toBe(1);
  });

  it('looks at the compressed files, because those are what a browser gets', async () => {
    build(BUILD);
    const { code, output } = await check(await serve(SITE, { ...SITE, 'assets/app-1a2b.js': 'stealPasswords()' }), folder);
    expect(output).toMatch(/different +assets\/app-1a2b\.js/);
    expect(code).toBe(1);
  });
});

describe('when there is nothing to compare', () => {
  it('says how to get the version that is online', async () => {
    build(BUILD);
    const { code, output } = await check(await serve({ ...SITE, 'index.html': page(NEWER_COMMIT) }), folder);
    expect(output).toContain(`git checkout ${NEWER_COMMIT}`);
    expect(output).not.toMatch(/different +/);
    expect(code).toBe(1);
  });

  it('explains a build with changes of its own', async () => {
    build({ ...BUILD, 'index.html': page(COMMIT, LOCAL_CHANGES) });
    const { code, output } = await check(await serve(SITE), folder);
    expect(output).toMatch(/changes of your own/);
    expect(code).toBe(1);
  });

  it('explains a build that was not made from a Git repository', async () => {
    build({ ...BUILD, 'index.html': page() });
    const { code, output } = await check(await serve(SITE), folder);
    expect(output).toMatch(/git clone/);
    expect(code).toBe(1);
  });

  it('asks for a build first', async () => {
    const { code, output } = await check(await serve(SITE), join(folder, 'dist'));
    expect(output).toMatch(/npm ci[\s\S]*npm run build/);
    expect(code).toBe(1);
  });

  it('recognises that another website answers', async () => {
    build(BUILD);
    const { code, output } = await check(await serve({ 'index.html': page() }), folder);
    expect(output).toMatch(/not .*the LEMNIS website/i);
    expect(code).toBe(1);
  });

  it('names the address that a visitor is sent on to', async () => {
    build(BUILD);
    const address = await listen(createServer((_, response) => response.writeHead(308, { location: 'https://lemnis.example/' }).end()));
    const { code, output } = await check(address, folder);
    expect(output).toContain('https://lemnis.example/');
    expect(code).toBe(1);
  });

  it('names the error of a site that is closed or broken', async () => {
    build(BUILD);
    const { code, output } = await check(await listen(createServer((_, response) => response.writeHead(403).end('Log in first'))), folder);
    expect(output).toMatch(/error 403/);
    expect(code).toBe(1);
  });

  it('reports a damaged answer in one readable line', async () => {
    build(BUILD);
    const notCompressed = createServer((_, response) => response.writeHead(200, { 'content-encoding': 'br' }).end('<!doctype html>'));
    const { code, output } = await check(await listen(notCompressed), folder);
    expect(output).toMatch(/^http:\/\/127\.0\.0\.1:\d+ sent a damaged answer\. Please try again\.\n$/);
    expect(code).toBe(1);
  });

  it.each([
    [[], /Which address/],
    [['not an address'], /not a web address/],
    [['ftp://lemnis.example'], /not a web address/],
    [['http://127.0.0.1:1'], /Could not reach http:\/\/127\.0\.0\.1:1 /],
  ])('answers %j with one readable line', async (args, answer) => {
    build(BUILD);
    const { code, output } = await check(...args);
    expect(output).toMatch(answer);
    expect(output.trim().split('\n').length).toBeLessThanOrEqual(2);
    expect(output).not.toMatch(/\n\s+at /);
    expect(code).toBe(1);
  });
});
