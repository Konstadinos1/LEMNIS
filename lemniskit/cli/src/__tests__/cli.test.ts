import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOUDS, createStarterManifestYaml, estimateProjectSavings, parseLemnisYaml, runsOn } from '@lemnis/sdk';
import { createCliProgram } from '../cli.js';
import { formatEstimateTable } from '../formatters.js';

let tempDir: string | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

describe('@lemnis/lemniskit CLI', () => {
  const tableFor = (yaml: string): string => formatEstimateTable(estimateProjectSavings(parseLemnisYaml(yaml).manifest));

  it.each([
    ['aws', 'AWS, on demand (us-east-1)', 'AWS BASELINE', 'm7i.large (runs today)'],
    ['azure', 'Azure, pay as you go (East US)', 'AZURE BASELINE', 'D2as_v5 (runs today)'],
    ['google', 'Google Cloud, on demand (us-central1)', 'GOOGLE CLOUD BASELINE', 'e2-standard-2 (runs today)'],
  ] as const)('compares with %s in that cloud’s own words', (cloud, title, column, baseline) => {
    const table = tableFor(createStarterManifestYaml('billing-api', { cloud }));
    expect(table).toContain(`LEMNIS estimate vs ${title}`);
    expect(table).toContain(`${CLOUDS[cloud].name} prices published ${CLOUDS[cloud].pricesPublished}`);
    for (const text of [column, baseline, `from_${cloud}`, 'TOTAL']) expect(table).toContain(text);
  });

  it('says which cloud each row belongs to when a project runs on two', () => {
    const table = tableFor(`
project: two-clouds
services:
  api: { image: "ghcr.io/acme/api:1.0.0", cpu: 2, memory: 8Gi, today: azure, usage: { egress: 1Ti } }
  jobs: { image: "ghcr.io/acme/jobs:1.0.0", cpu: 2, memory: 8Gi, usage: { egress: 1Ti } }
`);
    expect(table).toContain('vs AWS and Azure, pay as you go (us-east-1 and East US)');
    expect(table).toMatch(/^api +Azure: D2as_v5 \(cheapest fit\)/m);
    expect(table).toMatch(/^jobs +AWS: m5a\.large \(cheapest fit\)/m);
    expect(table).toMatch(/^egress +AWS: 1024 GiB internet +\$83\.16/m);
    expect(table).toMatch(/^egress +Azure: 1024 GiB internet +\$73\.92/m);
  });

  it('keeps every row aligned, including traffic, and never truncates a label', () => {
    const { manifest } = parseLemnisYaml(`
version: "1"
project: gpu-app
services:
  infer:
    image: ghcr.io/acme/infer:2.0.0
    cpu: 8
    memory: 32Gi
    gpu: { model: h100, count: 1 }
    today: google
  big:
    image: ghcr.io/acme/big:1.0.0
    cpu: 64
    memory: 512Gi
    usage: { egress: 20Ti, from_aws: 5Ti }
`);
    const est = estimateProjectSavings(manifest, 20);
    const table = formatEstimateTable(est);
    for (const svc of est.services) {
      expect(table).toContain(svc.baselineLabel);
    }
    const rows = table.split('\n').filter((line) => /^(SERVICE|infer|big|egress|from_aws|TOTAL) /.test(line));
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((line) => line.length)).size).toBe(1);
  });

  it('claims no saving on traffic that is free today', () => {
    const { manifest } = parseLemnisYaml(`
project: small-app
services:
  api: { image: "ghcr.io/acme/api:1.0.0", cpu: 1, memory: 2Gi, usage: { egress: 50Gi } }
`);
    const egress = formatEstimateTable(estimateProjectSavings(manifest)).split('\n').find((line) => line.startsWith('egress'));
    expect(egress).toMatch(/\$0\.00\s+\$0\.00\s+—$/);
  });

  it('reports a YAML syntax error on one line that names the file', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'lemnis-cli-'));
    const badFile = join(tempDir, 'other.yaml');
    writeFileSync(badFile, 'project: [unclosed\n');
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await createCliProgram().parseAsync(['node', 'lemniskit', 'estimate', '-f', badFile]);
    expect(process.exitCode).toBe(1);
    const message = String(errSpy.mock.calls[0][0]);
    expect(message).toContain(badFile);
    expect(message).not.toContain('\n');
    expect(message).not.toContain('Invalid lemnis.yaml');
  });

  describe('when something is wrong', () => {
    const run = async (...args: string[]) => {
      const out = vi.spyOn(console, 'log').mockImplementation(() => {});
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      await createCliProgram().parseAsync(['node', 'lemniskit', ...args]);
      const text = (spy: typeof out) => spy.mock.calls.map((call) => String(call[0])).join('\n');
      return { out: text(out), err: text(err) };
    };
    const starterFile = (): string => {
      tempDir = mkdtempSync(join(tmpdir(), 'lemnis-cli-'));
      const file = join(tempDir, 'lemnis.yaml');
      writeFileSync(file, createStarterManifestYaml('shop'));
      return file;
    };

    it('estimate --json reports errors as JSON too', async () => {
      const { out } = await run('estimate', '--json', '-f', '/nonexistent/lemnis.yaml');
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(out).error).toMatch(/not found/);
    });

    it('refuses a markup that is not a number instead of printing NaN', async () => {
      const { out, err } = await run('estimate', '-m', 'lots', '-f', starterFile());
      expect(process.exitCode).toBe(1);
      expect(err).toMatch(/between 0% and 25%/);
      expect(out).not.toMatch(/NaN/);
    });

    it('deploy never looks like it worked: it fails and says how to deploy today', async () => {
      const { err } = await run('deploy', '-f', starterFile());
      expect(process.exitCode).toBe(1);
      expect(err).toMatch(/Nothing was deployed/);
      expect(err).toMatch(/lemniskit sdl/);
    });

    it('deploy --dry-run shows the plan and succeeds', async () => {
      const { out } = await run('deploy', '--dry-run', '-f', starterFile());
      expect(process.exitCode).toBe(0);
      expect(out).toMatch(/Deployment plan for shop/);
    });
  });

  it('init writes a valid lemnis.yaml file on disk', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'lemnis-cli-'));
    const outFile = join(tempDir, 'lemnis.yaml');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const program = createCliProgram();
    await program.parseAsync(['node', 'lemniskit', 'init', 'payments-core', '-o', outFile]);

    const written = readFileSync(outFile, 'utf8');
    const { manifest } = parseLemnisYaml(written);
    expect(manifest.project).toBe('payments-core');
    expect(logSpy).toHaveBeenCalled();
  });

  describe('init with the server that runs today', () => {
    const init = async (...args: string[]) => {
      tempDir ??= mkdtempSync(join(tmpdir(), 'lemnis-cli-'));
      const file = join(tempDir, 'lemnis.yaml');
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'log').mockImplementation(() => {});
      process.exitCode = 0;
      await createCliProgram().parseAsync(['node', 'lemniskit', 'init', 'shop', ...args, '-o', file]);
      const api = existsSync(file) ? parseLemnisYaml(readFileSync(file, 'utf8')).manifest.services.api : undefined;
      return { api, error: errSpy.mock.calls.map(([message]) => String(message)).join('\n') };
    };

    it.each([
      ['--aws', 'c7i.xlarge', { cloud: 'aws', server: 'c7i.xlarge' }, { cpu: 4, memory: '8Gi' }],
      ['--azure', 'Standard_D4s_v5', { cloud: 'azure', server: 'D4s_v5' }, { cpu: 4, memory: '16Gi' }],
      ['--google', 'e2-standard-4', { cloud: 'google', server: 'e2-standard-4' }, { cpu: 4, memory: '16Gi' }],
    ])('%s %s sizes the file like it', async (option, server, origin, size) => {
      const { api } = await init(option, server);
      expect(process.exitCode).toBe(0);
      expect(api).toMatchObject(size);
      expect(runsOn(api!)).toEqual(origin);
    });

    it('explains an unknown server and writes no file', async () => {
      const { api, error } = await init('--aws', 'm5d.large');
      expect(process.exitCode).toBe(1);
      expect(error).toMatch(/unknown AWS server "m5d\.large".*Did you mean m5\.large/);
      expect(error).not.toMatch(/today/); // there is no file yet to change
      expect(api).toBeUndefined();
      expect((await init('--azure', 'm7i.large')).error).toMatch(/is an AWS server, not an Azure server/);
    });

    it('asks for one cloud at a time', async () => {
      const { api, error } = await init('--aws', 'm7i.large', '--google', 'e2-standard-2');
      expect(process.exitCode).toBe(1);
      expect(error).toMatch(/one cloud at a time.*--aws and --google/);
      expect(api).toBeUndefined();
    });
  });

  it.each([
    ['services: { api: { image: "app:1", cpu: 1, memory: 1Gi } }', '(1 service)'],
    ['services: { api: { image: "app:1", cpu: 1, memory: 1Gi }, jobs: { image: "app:1", cpu: 1, memory: 1Gi } }', '(2 services)'],
  ])('validate says how many services a file has: %s', async (services, expected) => {
    tempDir = mkdtempSync(join(tmpdir(), 'lemnis-cli-'));
    const file = join(tempDir, 'lemnis.yaml');
    writeFileSync(file, `project: shop\n${services}\n`);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await createCliProgram().parseAsync(['node', 'lemniskit', 'validate', '-f', file]);
    expect(String(logSpy.mock.calls[0]?.[0])).toContain(expected);
  });

  it('validate rejects malformed manifests with non-zero exit code', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const program = createCliProgram();
    await program.parseAsync(['node', 'lemniskit', 'validate', '-f', '/nonexistent/lemnis.yaml']);

    expect(process.exitCode).toBe(1);
    expect(errSpy).toHaveBeenCalled();
  });
});
