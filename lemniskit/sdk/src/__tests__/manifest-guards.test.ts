import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { estimateProjectSavings, parseLemnisYaml } from '../index.js';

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

  it('warns that Akash runs x86 when the service is on Graviton today', () => {
    const { warnings } = parseLemnisYaml(manifestWith('    today:\n      aws: m7g.large\n'));
    expect(warnings.join('\n')).toMatch(/"web".*m7g\.large.*ARM.*linux\/amd64/);
  });

  it('estimator backstop refuses an unknown today.aws instead of substituting a match', () => {
    // The schema rejects this first; build the object directly to exercise the estimator's own guard.
    const { manifest } = parseLemnisYaml(manifestWith('    today:\n      aws: t3a.large\n'));
    manifest.services.web.today = { aws: 'm9z.mega' };
    expect(() => estimateProjectSavings(manifest, 20)).toThrow(
      /service "web": unknown AWS instance "m9z\.mega"/,
    );
  });

  it('still accepts a known today.aws instance and fargate', () => {
    const known = parseLemnisYaml(manifestWith('    today:\n      aws: t3a.large\n')).manifest;
    expect(estimateProjectSavings(known, 20).services[0].awsBaselineLabel).toBe('t3a.large (runs today)');
    const fargate = parseLemnisYaml(manifestWith('    today:\n      aws: fargate\n')).manifest;
    expect(estimateProjectSavings(fargate, 20).services[0].awsBaselineLabel).toBe('AWS Fargate (runs today)');
  });
});

describe('@lemnis/sdk — today.aws checked at parse time', () => {
  it('validate (parse) rejects an unknown today.aws with its path and a way forward', () => {
    expect(() => parseLemnisYaml(manifestWith('    today:\n      aws: m5d.large\n'))).toThrow(
      /services\.web\.today\.aws: unknown AWS instance "m5d\.large".*Did you mean m5\.large.*Remove today\.aws to compare against the cheapest instance that fits/,
    );
  });

  it('rejects today.aws on a GPU service instead of silently using the catalog GPU rate', () => {
    const yaml = manifestWith('    gpu:\n      model: h100\n      count: 1\n    today:\n      aws: p9.mega\n');
    expect(() => parseLemnisYaml(yaml)).toThrow(/services\.web\.today\.aws: .*GPU services/);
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
