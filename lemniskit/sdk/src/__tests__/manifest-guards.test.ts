import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CLOUDS,
  CLOUD_IDS,
  estimateProjectSavings,
  parseLemnisYaml,
  readBackGiB,
  runsOn,
} from '../index.js';

const manifestWith = (serviceBody: string, extraTop = ''): string => `
version: "1"
project: guard-app
${extraTop}services:
  web:
    image: nginx:1.27
    cpu: 2
    memory: 8Gi
${serviceBody}`;

describe('@lemnis/sdk — manifest guards', () => {
  it('names an unknown service key instead of silently ignoring it', () => {
    const yaml = manifestWith('    max_montly_price: 20\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web.*max_montly_price/);
  });

  it('names an unknown top-level key', () => {
    const yaml = manifestWith('', 'regoin: us-east\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/regoin/);
  });

  it('rejects expose.to naming a service that does not exist', () => {
    const yaml = manifestWith('    expose:\n      - port: 80\n        to: [ghost]\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web\.expose\.0\.to.*"ghost" is not a service/);
  });

  it('rejects expose.to naming a service in another placement group', () => {
    const yaml = `
version: "1"
project: guard-app
services:
  api:
    image: ghcr.io/acme/api:1.0.0
    cpu: 1
    memory: 2Gi
  infer:
    image: ghcr.io/acme/infer:1.0.0
    cpu: 1
    memory: 2Gi
    placement: gpu
    expose:
      - port: 8000
        to: [api]
`;
    expect(() => parseLemnisYaml(yaml)).toThrow(/"api" is in placement group "default", not "gpu"/);
  });

  it('accepts expose.to naming another service in the same group', () => {
    const yaml = `
version: "1"
project: guard-app
services:
  api:
    image: ghcr.io/acme/api:1.0.0
    cpu: 1
    memory: 2Gi
  infer:
    image: ghcr.io/acme/infer:1.0.0
    cpu: 1
    memory: 2Gi
    expose:
      - port: 8000
        to: [api]
`;
    expect(() => parseLemnisYaml(yaml)).not.toThrow();
  });

  it('refuses a port that says neither who may reach it nor that it is public', () => {
    for (const rule of ['port: 5432', 'port: 5432\n        to: []']) {
      const yaml = manifestWith(`    expose:\n      - ${rule}\n`);
      expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web\.expose\.0.*port 5432.*"as".*"to"/);
    }
  });

  it.each([
    ['memory: 64Mi', /services\.web\.memory: must be between 128Mi and 512Gi/],
    ['memory: 1Ti', /services\.web\.memory: must be between 128Mi and 512Gi/],
    ['memory: 2Gi, storage: 3Ti', /services\.web\.storage: must be at most 2Ti/],
  ])('refuses a size the compute canister would refuse: %s', (size, reason) => {
    const yaml = `project: size-app\nservices:\n  web: { image: "nginx:1.27", cpu: 1, ${size} }\n`;
    expect(() => parseLemnisYaml(yaml)).toThrow(reason);
  });

  it('refuses a service that exposes a port to itself', () => {
    const yaml = manifestWith('    expose:\n      - port: 80\n        to: [web]\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web\.expose\.0\.to.*cannot list itself/);
  });

  it('accepts Compose-style x- sections with anchors and merges', () => {
    const { manifest } = parseLemnisYaml(`
project: compose-app
x-defaults: &defaults
  cpu: 1
  memory: 2Gi
  env: { LOG_LEVEL: info }
services:
  api: { <<: *defaults, image: "ghcr.io/acme/api:1.0.0" }
  worker: { <<: *defaults, image: "ghcr.io/acme/worker:1.0.0", cpu: 2 }
`);
    expect(manifest.services.api).toMatchObject({ cpu: 1, memory: '2Gi', env: { LOG_LEVEL: 'info' } });
    expect(manifest.services.worker.cpu).toBe(2);
  });

  it('says why a GPU without a checkable Akash price is not offered', () => {
    const yaml = manifestWith('    gpu: { model: l40s, count: 1 }\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web\.gpu\.model: use h100 or a100.*no published Akash price/);
  });

  it.each([
    ['aws', 'm7g.large'],
    ['azure', 'D2ps_v5'],
    ['google', 't2a-standard-2'],
  ])('warns that Akash runs x86 when the service is on ARM at %s today', (cloud, server) => {
    const { warnings } = parseLemnisYaml(manifestWith(`    today: { ${cloud}: ${server} }\n`));
    expect(warnings.join('\n')).toMatch(new RegExp(`"web".*${server.replace('.', '\\.')}.*ARM.*linux/amd64`));
  });

  it('estimator backstop refuses an unknown server instead of substituting a match', () => {
    // The schema rejects this first; build the object directly to exercise the estimator's own guard.
    const { manifest } = parseLemnisYaml(manifestWith('    today:\n      aws: t3a.large\n'));
    manifest.services.web.today = { aws: 'm9z.mega' };
    expect(() => estimateProjectSavings(manifest, 20)).toThrow(
      /service "web": unknown AWS server "m9z\.mega"/,
    );
  });
});

describe('where a service runs today', () => {
  const web = (body: string) => parseLemnisYaml(manifestWith(body)).manifest.services.web;

  it('is AWS unless the file says otherwise', () => {
    expect(runsOn(web(''))).toEqual({ cloud: 'aws' });
    expect(runsOn(web('    today: { aws: fargate }\n'))).toEqual({ cloud: 'aws', server: 'fargate' });
  });

  it.each(CLOUD_IDS)('can be %s, with or without the server', (cloud) => {
    const server = CLOUDS[cloud].typicalServer;
    expect(runsOn(web(`    today: ${cloud}\n`))).toEqual({ cloud });
    expect(runsOn(web(`    today: { ${cloud}: ${server} }\n`))).toEqual({ cloud, server });
    expect(runsOn(web(`    gpu: { model: h100, count: 1 }\n    today: ${cloud}\n`))).toEqual({ cloud });
  });

  it.each([
    ['two clouds', '{ aws: m7i.large, azure: D2as_v5 }'],
    ['no cloud', '{}'],
    ['a cloud without a server', '{ azure: }'],
    ['a cloud LEMNIS has no prices for', 'oracle'],
    ['a short name for Google Cloud', '{ gcp: e2-standard-2 }'],
    ['a server without its cloud', 'm7i.large'],
  ])('is refused with the way to write it: %s', (_case, today) => {
    expect(() => web(`    today: ${today}\n`)).toThrow(
      /services\.web\.today: name one cloud: aws, azure or google\. For example "today: azure", or "today: \{ azure: D2as_v5 \}"/,
    );
  });

  it('must be a server LEMNIS has a price for', () => {
    expect(() => web('    today:\n      aws: m5d.large\n')).toThrow(
      /services\.web\.today\.aws: unknown AWS server "m5d\.large"\. Did you mean m5\.large.*Write "today: aws" to compare with the cheapest server that fits/,
    );
    expect(() => web('    today: { azure: D2ds_v5 }\n')).toThrow(
      /services\.web\.today\.azure: unknown Azure server "D2ds_v5"\. Did you mean D2s_v5.*Write "today: azure"/,
    );
    expect(() => web('    today: { azure: m7i.large }\n')).toThrow(/"m7i\.large" is an AWS server, not an Azure server/);
  });

  it('is only the cloud for a GPU service, whose price is per GPU', () => {
    const gpuOn = (today: string) => web(`    gpu: { model: h100, count: 1 }\n    today: ${today}\n`);
    expect(() => gpuOn('{ aws: p5.48xlarge }')).toThrow(/services\.web\.today\.aws: GPU services are compared by GPU.*Write "today: aws"/);
    expect(() => gpuOn('{ google: a3-highgpu-8g }')).toThrow(/services\.web\.today\.google: .*Write "today: google"/);
  });
});

describe('data a service would still read from its cloud', () => {
  const usage = (today: string, field: string) => manifestWith(`${today}    usage: { ${field}: 50Gi }\n`);

  it('is counted for the cloud the service runs on', () => {
    expect(readBackGiB(parseLemnisYaml(usage('', 'from_aws')).manifest.services.web)).toBe(50);
    expect(readBackGiB(parseLemnisYaml(usage('    today: google\n', 'from_google')).manifest.services.web)).toBe(50);
    expect(readBackGiB(parseLemnisYaml(manifestWith('')).manifest.services.web)).toBe(0);
  });

  it('is refused when it names another cloud', () => {
    expect(() => parseLemnisYaml(usage('    today: { azure: D2as_v5 }\n', 'from_aws'))).toThrow(
      /services\.web\.usage\.from_aws: this service is compared with Azure, so use from_azure/,
    );
    expect(() => parseLemnisYaml(usage('', 'from_google'))).toThrow(
      /services\.web\.usage\.from_google: this service is compared with AWS, so use from_aws or add "today: google"/,
    );
  });

  it('asks for a region near that cloud', () => {
    const { warnings } = parseLemnisYaml(usage('    today: azure\n', 'from_azure'));
    expect(warnings.join('\n')).toMatch(/"web" reads data from Azure.*Set "region".*near it/);
  });
});

describe('@lemnis/sdk — shipped YAML examples stay valid', () => {
  const docs = ['../../../../docs/ARCHITECTURE.md', '../../../../docs/superpowers/specs/2026-11-13-lemnis-container-migration-mvp-design.md'];
  for (const rel of docs) {
    it(`every lemnis.yaml example in ${rel.split('/').pop()} parses`, () => {
      const text = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
      const blocks = [...text.matchAll(/```yaml\n([\s\S]*?)```/g)]
        .map((m) => m[1])
        .filter((b) => /^project:/m.test(b) && /^services:/m.test(b));
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) {
        expect(() => parseLemnisYaml(block)).not.toThrow();
      }
    });
  }
});

describe('mistakes are explained in plain words', () => {
  it.each([
    ['an empty file', '', /the file is empty/],
    ['missing parts', 'project: x', /project: needs at least 2 characters; services: is missing/],
    ['a wrong version', 'version: 2\nproject: app\nservices: { web: { image: "app:1", cpu: 1, memory: 1Gi } }', /version: use "1"/],
    ['a size without a unit', manifestWith('    storage: 20\n'), /storage: needs a unit.*8Gi/],
    ['a size in GB', manifestWith('    storage: 20GB\n'), /storage: needs a unit.*8Gi/],
    ['a number in env', manifestWith('    env: { PORT: 8080 }\n'), /env\.PORT: should be text. Put it in quotes: "8080"/],
    ['a list that is not one', manifestWith('    expose: 80\n'), /expose: should be a list/],
    ['half a GPU', manifestWith('    gpu: { model: h100, count: 0.5 }\n'), /gpu\.count: should be a whole number/],
    ['too many GPUs', manifestWith('    gpu: { model: h100, count: 9 }\n'), /gpu\.count: must be at most 8/],
    ['a price of zero', manifestWith('    max_monthly_price: 0\n'), /max_monthly_price: must be more than 0/],
  ])('%s', (_case, yaml, message) => {
    expect(() => parseLemnisYaml(yaml)).toThrow(message);
  });
});
