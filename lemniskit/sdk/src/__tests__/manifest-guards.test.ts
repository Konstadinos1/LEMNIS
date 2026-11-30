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

  it('estimator backstop refuses an unknown today.aws instead of substituting a match', () => {
    // The schema rejects this first; build the object directly to exercise the estimator's own guard.
    const { manifest } = parseLemnisYaml(manifestWith('    today:\n      aws: t3a.large\n'));
    manifest.services.web.today = { aws: 'm9z.mega' };
    expect(() => estimateProjectSavings(manifest, 20)).toThrow(
      /service "web": unknown AWS instance "m9z\.mega" in today\.aws/,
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
    expect(() => parseLemnisYaml(manifestWith('    today:\n      aws: m5.large\n'))).toThrow(
      /services\.web\.today\.aws: unknown AWS instance "m5\.large".*remove today\.aws to compare against a matched x86 instance/,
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
