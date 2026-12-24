import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  AWS_INSTANCES,
  createStarterManifestYaml,
  generateAkashSdl,
  parseLemnisYaml,
  parseSizeToMiB,
} from '../index.js';

interface SdlDocument {
  services: Record<string, { expose?: unknown[] }>;
  profiles: {
    compute: Record<string, { resources: { gpu?: { attributes: { vendor: { nvidia: unknown[] } } } } }>;
  };
}

describe('@lemnis/sdk — manifest schema & validation', () => {
  it('parses starter manifest with zero warnings', () => {
    const { manifest, warnings } = parseLemnisYaml(createStarterManifestYaml('Shop API'));
    expect(manifest.project).toBe('shop-api');
    expect(manifest.services.api.cpu).toBe(2);
    expect(warnings).toEqual([]);
  });

  it('starts from any AWS instance the customer runs today', () => {
    for (const { id, vcpu, memoryGiB } of AWS_INSTANCES) {
      const { manifest } = parseLemnisYaml(createStarterManifestYaml('shop', { awsInstance: id }));
      const { api } = manifest.services;
      expect([api.today?.aws, api.cpu, parseSizeToMiB(api.memory)]).toEqual([id, vcpu, memoryGiB * 1024]);
    }
    expect(() => createStarterManifestYaml('shop', { awsInstance: 'm5d.large' })).toThrow(/unknown AWS instance "m5d\.large"/);
  });

  it.each([
    ['Café Shop!', 'caf-shop'],
    ['2026', '2026'],
    ['true', 'true'],
    ['1e5', '1e5'],
    [`${'long-'.repeat(12)}abc-name`, `${'long-'.repeat(12)}abc`],
    ['a', 'my-lemnis-app'],
    ['---', 'my-lemnis-app'],
  ])('turns the name "%s" into a project the parser accepts', (name, project) => {
    expect(parseLemnisYaml(createStarterManifestYaml(name)).manifest.project).toBe(project);
  });

  it('starts with the disk and traffic the customer already knows', () => {
    const yaml = createStarterManifestYaml('shop', { storageGiB: 250, egressGiB: 0, fromAwsGiB: 75 });
    const { api } = parseLemnisYaml(yaml).manifest.services;
    expect([api.storage, api.usage]).toEqual(['250Gi', { egress: '0Gi', from_aws: '75Gi' }]);
  });

  it('warns when secret-like env keys or unpinned image tags are present', () => {
    const text = `
version: "1"
project: test-app
services:
  web:
    image: nginx:latest
    cpu: 1
    memory: 2Gi
    env:
      DATABASE_URL: postgres://user:pass@host/db
    usage:
      from_aws: 200Gi
`;
    const { warnings } = parseLemnisYaml(text);
    expect(warnings.some((w) => w.includes('unpinned image tag'))).toBe(true);
    expect(warnings.some((w) => w.includes('DATABASE_URL'))).toBe(true);
    expect(warnings.some((w) => w.includes('without a pinned region'))).toBe(true);
  });

  it('rejects invalid memory strings and empty services', () => {
    expect(() => parseSizeToMiB('100GB')).toThrow();
    expect(() => parseLemnisYaml('version: "1"\nproject: app\nservices: {}')).toThrow();
  });
});

describe('@lemnis/sdk — deterministic Akash SDL v2.0 generator', () => {
  it('generates valid deterministic SDL with placement groups, GPUs, and bid caps', () => {
    const { manifest } = parseLemnisYaml(`
version: "1"
project: inference-stack
region: eu-west
services:
  api:
    image: ghcr.io/acme/api:1.0.0
    cpu: 2
    memory: 4Gi
    storage: 10Gi
    expose:
      - port: 8080
        as: 80
  worker:
    image: ghcr.io/acme/worker:1.0.0
    cpu: 4
    memory: 16Gi
    gpu:
      model: h100
      count: 1
    placement: gpu-pool
`);
    const sdl1 = generateAkashSdl(manifest, 20);
    const sdl2 = generateAkashSdl(manifest, 20);
    expect(sdl1).toBe(sdl2);
    expect(sdl1).toContain('version: \'2.0\'');
    expect(sdl1).toContain('region: eu-west');
    expect(sdl1).toContain('model: h100');
    expect(sdl1).toContain('gpu-pool:');
    expect(sdl1).toContain('denom: uact');
  });

  it('asks for the 80 GB A100, the card the AWS price is for', () => {
    const { manifest } = parseLemnisYaml(`
project: a100-app
services:
  infer: { image: "ghcr.io/acme/infer:1.0.0", cpu: 8, memory: 32Gi, gpu: { model: a100, count: 1 } }
`);
    const sdl = yaml.load(generateAkashSdl(manifest)) as SdlDocument;
    expect(sdl.profiles.compute.infer.resources.gpu?.attributes.vendor.nvidia).toEqual([{ model: 'a100', ram: '80Gi' }]);
  });

  it('publishes a port only when the manifest says so', () => {
    const { manifest } = parseLemnisYaml(`
project: ports-app
services:
  api:
    image: ghcr.io/acme/api:1.0.0
    cpu: 1
    memory: 2Gi
    expose: [{ port: 8080, as: 80 }]
  db:
    image: postgres:17.2
    cpu: 1
    memory: 2Gi
    expose: [{ port: 5432, as: 5432, to: [api] }]
`);
    const sdl = yaml.load(generateAkashSdl(manifest)) as SdlDocument;
    expect(sdl.services.api.expose).toEqual([{ port: 8080, as: 80, to: [{ global: true }] }]);
    expect(sdl.services.db.expose).toEqual([{ port: 5432, as: 5432, to: [{ service: 'api' }] }]);
  });
});
