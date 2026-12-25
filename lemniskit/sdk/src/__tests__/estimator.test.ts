import { describe, expect, it } from 'vitest';
import {
  CLOUDS,
  CLOUD_IDS,
  GPU_CATALOG,
  type LemnisManifest,
  type ProjectSavingsEstimate,
  estimateProjectSavings,
  parseLemnisYaml,
  usdToMicroUsd,
} from '../index.js';

const HOURS = 730;

const manifestFor = (service: string): LemnisManifest =>
  parseLemnisYaml(`
version: "1"
project: estimate-app
region: us-east
services:
  app: { image: "ghcr.io/acme/app:1.0.0", ${service} }
`).manifest;

const estimate = (service: string, markup = 20): ProjectSavingsEstimate =>
  estimateProjectSavings(manifestFor(service), markup);

describe('what a service costs today', () => {
  const SMALL_API = 'cpu: 2, memory: 8Gi, storage: 20Gi';
  const GPU_SERVER = 'cpu: 8, memory: 32Gi, storage: 100Gi';

  it.each([
    ['aws', 'm7i.large', 0.1008 * HOURS + 20 * 0.08],
    ['azure', 'D2s_v5', 0.096 * HOURS + 20 * 0.0803],
    ['google', 'n2-standard-2', 0.07771382 * HOURS + 20 * 0.08],
  ])('is, at %s, the price of the server the customer names: %s', (cloud, server, usd) => {
    const [app] = estimate(`${SMALL_API}, today: { ${cloud}: ${server} }`).services;
    expect(app).toMatchObject({ cloud, baselineLabel: `${server} (runs today)` });
    expect(app.cloudMonthlyUsd).toBeCloseTo(usd, 2);
  });

  it.each([
    ['aws', 'm5a.large', 0.086 * HOURS + 20 * 0.08],
    ['azure', 'D2as_v5', 0.086 * HOURS + 20 * 0.0803],
    ['google', 'e2-standard-2', 0.06701142 * HOURS + 20 * 0.08],
  ])('is otherwise, at %s, the cheapest server that fits: %s', (cloud, server, usd) => {
    const [app] = estimate(`${SMALL_API}, today: ${cloud}`).services;
    expect(app).toMatchObject({ cloud, baselineLabel: `${server} (cheapest fit)` });
    expect(app.cloudMonthlyUsd).toBeCloseTo(usd, 2);
  });

  it('is compared with AWS when the file does not say where it runs', () => {
    expect(estimate(SMALL_API)).toEqual(estimate(`${SMALL_API}, today: aws`));
  });

  it.each(CLOUD_IDS)('exists at %s for the largest service a manifest may ask for', (cloud) => {
    const [app] = estimate(`cpu: 64, memory: 512Gi, storage: 0Gi, today: ${cloud}`).services;
    expect(app.cloudMonthlyUsd).toBeGreaterThan(app.lemnisMonthlyUsd);
  });

  it('does not charge for the 20 GB of disk that Fargate includes', () => {
    const compute = (2 * 0.04048 + 8 * 0.004445) * HOURS;
    const [included] = estimate('cpu: 2, memory: 8Gi, storage: 20Gi, today: { aws: fargate }').services;
    const [larger] = estimate('cpu: 2, memory: 8Gi, storage: 50Gi, today: { aws: Fargate }').services;
    expect(included.baselineLabel).toBe('AWS Fargate (runs today)');
    expect(included.cloudMonthlyUsd).toBeCloseTo(compute, 2);
    expect(larger.cloudMonthlyUsd).toBeCloseTo(compute + 30 * 0.000111 * HOURS, 2);
  });

  it.each([
    ['aws', 'h100', '1x H100 (p5.4xlarge)', 6.88 * HOURS + 8],
    ['aws', 'a100', '1x A100 80GB (share of p4de.24xlarge)', (27.44705 / 8) * HOURS + 8],
    ['azure', 'h100', '1x H100 (NC40ads_H100_v5)', 6.98 * HOURS + 8.03],
    ['azure', 'a100', '1x A100 80GB (NC24ads_A100_v4)', 3.673 * HOURS + 8.03],
    ['google', 'h100', '1x H100 (share of a3-highgpu-8g)', (88.4899999 / 8) * HOURS + 8],
    ['google', 'a100', '1x A100 80GB (a2-ultragpu-1g)', 5.06879789 * HOURS + 8],
  ])('is, at %s, the price of one %s in the machine it comes in', (cloud, model, label, usd) => {
    const { services, notes } = estimate(`${GPU_SERVER}, today: ${cloud}, gpu: { model: ${model}, count: 1 }`);
    expect(services[0].baselineLabel).toBe(label);
    expect(services[0].cloudMonthlyUsd).toBeCloseTo(usd, 2);
    expect(/only in machines of 8/.test(notes.join('\n'))).toBe(label.includes('share of'));
  });

  it('says when a cloud only rents a GPU together with others', () => {
    const { notes } = estimate(`${GPU_SERVER}, today: google, gpu: { model: h100, count: 1 }`);
    expect(notes.join('\n')).toMatch(
      /Google Cloud rents the H100 only in machines of 8 \(a3-highgpu-8g\) for longer than a few days\..*share for your GPUs.*higher/,
    );
  });
});

describe('a project with several services', () => {
  const both = (first: string, second: string): ProjectSavingsEstimate =>
    estimateProjectSavings(
      parseLemnisYaml(`
project: shared-app
region: us-east
services:
  api: { image: "ghcr.io/acme/api:1.0.0", cpu: 2, memory: 8Gi, storage: 20Gi, ${first} }
  worker: { image: "ghcr.io/acme/worker:1.0.0", cpu: 2, memory: 8Gi, storage: 20Gi, ${second} }
`).manifest,
    );
  const notesOf = (first: string, second: string): string => both(first, second).notes.join('\n');

  it('warns that a server named twice is counted twice', () => {
    expect(notesOf('today: { aws: m7i.large }', 'today: { aws: M7i.large }')).toMatch(
      /2 services run on m7i\.large.*each counted as its own.*share one.*AWS bill is lower than shown/,
    );
    expect(notesOf('today: { azure: D2as_v5 }', 'today: { azure: Standard D2as v5 }')).toMatch(
      /2 services run on D2as_v5.*Azure bill is lower than shown/,
    );
    expect(notesOf('today: { aws: m7i.large }', 'today: { aws: c7i.large }')).not.toMatch(/counted as its own/);
    expect(notesOf('today: { aws: fargate }', 'today: { aws: fargate }')).not.toMatch(/counted as its own/);
    expect(notesOf('today: azure', 'today: azure')).not.toMatch(/counted as its own/);
  });

  it('shares the free traffic of one cloud', () => {
    const { clouds } = both('usage: { egress: 100Gi }', 'usage: { egress: 100Gi }');
    expect(clouds).toHaveLength(1);
    expect(clouds[0]).toMatchObject({ cloud: 'aws', egressGiB: 200, egressMonthlyUsd: 9 });
  });

  it('counts free traffic and prices for each cloud on its own', () => {
    const est = both(
      'today: google, usage: { egress: 250Gi, from_google: 10Gi }',
      'today: { aws: m7i.large }, usage: { egress: 150Gi }',
    );
    expect(est.clouds).toEqual([
      { cloud: 'aws', pricesPublished: CLOUDS.aws.pricesPublished, egressGiB: 150, egressMonthlyUsd: 4.5, readBackGiB: 0, readBackMonthlyUsd: 0 },
      { cloud: 'google', pricesPublished: CLOUDS.google.pricesPublished, egressGiB: 250, egressMonthlyUsd: 4.25, readBackGiB: 10, readBackMonthlyUsd: 1.2 },
    ]);
    const [api, worker] = est.services;
    expect(est.totalCloudMonthlyUsd).toBeCloseTo(api.cloudMonthlyUsd + worker.cloudMonthlyUsd + 4.5 + 4.25, 2);
    expect(est.totalLemnisMonthlyUsd).toBeCloseTo(api.lemnisMonthlyUsd + worker.lemnisMonthlyUsd + 1.2, 2);
    expect(est.notes.join('\n')).toMatch(/3-year commitment.*AWS and Google Cloud would cost/);
  });
});

describe('LEMNIS price', () => {
  it("assumes twice the default prices in Akash's provider software, plus the markup", () => {
    const [app] = estimate('cpu: 2, memory: 8Gi, storage: 20Gi').services;
    expect(app.akashBaseMonthlyUsd).toBeCloseTo(2 * (2 * 1.6 + 8 * 0.8 + 20 * 0.02), 2);
    expect(app.lemnisMonthlyUsd).toBeCloseTo(24, 2);
  });

  it('charges CPU, memory and disk in full next to a GPU', () => {
    const size = 'cpu: 8, memory: 32Gi, storage: 100Gi';
    const plain = estimate(size).services[0].lemnisMonthlyUsd;
    const withGpu = estimate(`${size}, gpu: { model: h100, count: 1 }`).services[0].lemnisMonthlyUsd;
    const gpuOnly = GPU_CATALOG.h100.akashHourlyUsd.typical * HOURS * 1.2;
    expect(withGpu - plain).toBeCloseTo(gpuOnly, 1);
  });

  it('shows how much a GPU saving moves with recent Akash offers', () => {
    const { notes } = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, gpu: { model: h100, count: 1 }');
    expect(notes.join('\n')).toMatch(/H100.*\$2\.55 to \$3\.16.*"app" saves between 43% and 53%/);
  });

  it.each([Number.NaN, -1, 26])('refuses a markup of %s', (markup) => {
    expect(() => estimate('cpu: 1, memory: 2Gi', markup)).toThrow(/between 0% and 25%/);
  });
});

describe('traffic', () => {
  const traffic = (cloud: string, usage: string) =>
    estimate(`cpu: 2, memory: 8Gi, storage: 20Gi, today: ${cloud}, usage: { ${usage} }`);

  it.each([
    ['aws', '500Gi', 400 * 0.09],
    ['azure', '500Gi', 400 * 0.08],
    ['google', '500Gi', 300 * 0.085],
    // 20 TiB is 20,480 GiB. AWS and Azure count their steps after the free amount, Google from zero.
    // The first step is 10,240 GiB at AWS and 10,000 at Azure.
    ['aws', '20Ti', 10_240 * 0.09 + 10_140 * 0.085],
    ['azure', '20Ti', 10_000 * 0.08 + 10_380 * 0.065],
    ['google', '20Ti', 10_040 * 0.085 + 10_240 * 0.065],
  ])('at %s, %s to the internet uses the free amount first and then the volume prices', (cloud, egress, usd) => {
    expect(traffic(cloud, `egress: ${egress}`).clouds[0].egressMonthlyUsd).toBeCloseTo(usd, 2);
  });

  it.each([
    ['aws', 9],
    ['azure', 8.7],
    ['google', 12],
  ])('keeps charging the customer for data their services still read from %s', (cloud, usd) => {
    const est = traffic(cloud, `from_${cloud}: 100Gi`);
    expect(est.clouds[0].readBackMonthlyUsd).toBeCloseTo(usd, 2);
    expect(est.totalLemnisMonthlyUsd).toBeCloseTo(est.services[0].lemnisMonthlyUsd + usd, 2);
    expect(est.notes.join('\n')).toMatch(/still read from .* stays on that bill.*counted in the LEMNIS column/);
  });
});

describe('3-year commitments', () => {
  const notesOf = (service: string) => estimate(service).notes.join('\n');

  it('says so when the cloud would be cheaper than LEMNIS', () => {
    const est = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, gpu: { model: h100, count: 1 }');
    expect(est.totalCloudThreeYearMonthlyUsd).toBeCloseTo(2.97216 * HOURS + 8, 2);
    expect(est.totalCloudThreeYearMonthlyUsd).toBeLessThan(est.totalLemnisMonthlyUsd);
    expect(est.notes.join('\n')).toMatch(/3-year commitment.*AWS would cost \$2,177\.68 a month, 13% less than LEMNIS/);
    expect(notesOf('cpu: 2, memory: 8Gi, storage: 20Gi, today: google')).toMatch(
      /3-year commitment.*Google Cloud would cost \$23\.61 a month, 2% less than LEMNIS/,
    );
  });

  it('otherwise says what LEMNIS would still save', () => {
    expect(notesOf('cpu: 2, memory: 8Gi, storage: 20Gi')).toMatch(
      /3-year commitment.*AWS would cost \$28\.61 a month.*LEMNIS would still save 16%/,
    );
  });

  it('says so when the price list has none, instead of showing a wrong total', () => {
    const est = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, today: google, gpu: { model: a100, count: 1 }');
    expect(est.services[0].cloudThreeYearMonthlyUsd).toBeNull();
    expect(est.totalCloudThreeYearMonthlyUsd).toBeNull();
    expect(est.notes.join('\n')).toMatch(/no 3-year price for "app" at Google Cloud.*usually costs less than the price shown/);
  });
});

describe.each(CLOUD_IDS)('the promise of half the price at %s', (cloud) => {
  const SIZES = [['0.25', '512Mi'], ['1', '2Gi'], ['2', '4Gi'], ['3', '7Gi'], ['5', '11Gi'], ['16', '64Gi'], ['64', '512Gi']];

  it.each(SIZES)('sets a price limit the compute canister accepts for %s vCPU and %s', (cpu, memory) => {
    const [app] = estimate(`cpu: ${cpu}, memory: ${memory}, storage: 13Gi, today: ${cloud}`).services;
    const cloudHourly = usdToMicroUsd(app.cloudMonthlyUsd / HOURS);
    expect(usdToMicroUsd(app.bidCapHourlyUsd) * 2n <= cloudHourly).toBe(true);
  });

  it('never rounds a saving up', () => {
    for (const [cpu, memory] of SIZES) {
      const est = estimate(`cpu: ${cpu}, memory: ${memory}, storage: 13Gi, today: ${cloud}`);
      const exact = (1 - est.totalLemnisMonthlyUsd / est.totalCloudMonthlyUsd) * 100;
      expect(est.totalSavedPercent).toBeLessThanOrEqual(exact);
    }
  });
});

describe('a saving of less than half', () => {

  it.each([
    ['{ aws: t3a.medium }', 'AWS'],
    ['{ azure: B2als_v2 }', 'Azure'],
    ['{ google: e2-medium }', 'Google Cloud'],
  ])('is pointed out for a small shared server: %s', (today, name) => {
    const est = estimate(`cpu: 2, memory: 4Gi, today: ${today}`);
    expect(est.services[0].savedPercent).toBeLessThan(50);
    expect(est.services[0].belowTargetSavings).toBe(true);
    expect(est.notes.join('\n')).toMatch(
      new RegExp(`"app" is estimated to save less than 50%.*below half the ${name} price.*max_monthly_price`),
    );
  });

  it("uses the customer's own price limit when they set one", () => {
    const [app] = estimate('cpu: 2, memory: 8Gi, max_monthly_price: 60').services;
    expect(app.bidCapMonthlyUsd).toBe(60);
  });
});
