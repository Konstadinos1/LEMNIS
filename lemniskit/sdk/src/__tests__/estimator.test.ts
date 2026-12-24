import { describe, expect, it } from 'vitest';
import {
  AWS_INSTANCES,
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

describe('AWS prices', () => {
  it('come from the official list, with a cheaper 3-year rate for every instance', () => {
    expect(AWS_INSTANCES.length).toBeGreaterThan(300);
    expect(AWS_INSTANCES.find((i) => i.id === 'm7i.large')).toMatchObject({ vcpu: 2, memoryGiB: 8, hourlyUsd: 0.1008 });
    for (const inst of AWS_INSTANCES) {
      expect(inst.hourlyUsd, inst.id).toBeGreaterThan(0);
      expect(inst.threeYearHourlyUsd, inst.id).toBeLessThan(inst.hourlyUsd);
    }
  });
});

describe('AWS baseline', () => {
  it('is the instance the customer runs today, when they name it', () => {
    const [app] = estimate('cpu: 2, memory: 8Gi, storage: 20Gi, today: { aws: m7i.large }').services;
    expect(app.awsBaselineLabel).toBe('m7i.large (runs today)');
    expect(app.awsMonthlyUsd).toBeCloseTo(0.1008 * HOURS + 20 * 0.08, 2);
  });

  it('is otherwise the cheapest steady x86 instance that fits, never the one that flatters LEMNIS', () => {
    const [app] = estimate('cpu: 2, memory: 8Gi, storage: 20Gi').services;
    expect(app.awsBaselineLabel).toBe('m5a.large (cheapest fit)');
    expect(app.awsMonthlyUsd).toBeCloseTo(0.086 * HOURS + 20 * 0.08, 2);
  });

  it.each([['0.5', '1Gi'], ['1', '2Gi'], ['2', '8Gi'], ['8', '64Gi'], ['48', '96Gi']])(
    'for %s vCPU and %s never matches a burstable or ARM instance on its own',
    (cpu, memory) => {
      const id = estimate(`cpu: ${cpu}, memory: ${memory}`).services[0].awsBaselineLabel.split(' ')[0];
      expect(AWS_INSTANCES.find((i) => i.id === id)).toMatchObject({ burstable: false, arm: false });
    },
  );

  it('exists for the largest service a manifest may ask for', () => {
    const [app] = estimate('cpu: 64, memory: 512Gi, storage: 0Gi').services;
    expect(app.awsBaselineLabel).toBe('r5a.16xlarge (cheapest fit)');
    expect(app.awsMonthlyUsd).toBeCloseTo(3.616 * HOURS, 2);
  });

  it('does not charge for the 20 GB of disk that Fargate includes', () => {
    const compute = (2 * 0.04048 + 8 * 0.004445) * HOURS;
    const included = estimate('cpu: 2, memory: 8Gi, storage: 20Gi, today: { aws: fargate }').services[0];
    const larger = estimate('cpu: 2, memory: 8Gi, storage: 50Gi, today: { aws: fargate }').services[0];
    expect(included.awsMonthlyUsd).toBeCloseTo(compute, 2);
    expect(larger.awsMonthlyUsd).toBeCloseTo(compute + 30 * 0.000111 * HOURS, 2);
  });

  it('prices GPUs by the machine AWS rents them in', () => {
    const h100 = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, gpu: { model: h100, count: 1 }');
    expect(h100.services[0].awsBaselineLabel).toBe('1x H100 (p5.4xlarge)');
    expect(h100.services[0].awsMonthlyUsd).toBeCloseTo(6.88 * HOURS + 8, 2);

    const a100 = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, gpu: { model: a100, count: 1 }');
    expect(a100.services[0].awsMonthlyUsd).toBeCloseTo((27.44705 / 8) * HOURS + 8, 2);
    expect(a100.notes.join('\n')).toMatch(/AWS only rents the A100 80GB in machines of 8/);
  });
});

describe('several services on one machine', () => {
  const both = (first: string, second: string): string =>
    estimateProjectSavings(
      parseLemnisYaml(`
project: shared-app
services:
  api: { image: "ghcr.io/acme/api:1.0.0", cpu: 1, memory: 2Gi, today: { aws: ${first} } }
  worker: { image: "ghcr.io/acme/worker:1.0.0", cpu: 1, memory: 2Gi, today: { aws: ${second} } }
`).manifest,
    ).notes.join('\n');

  it('warns that an instance named twice is counted twice', () => {
    expect(both('m7i.large', 'M7i.large')).toMatch(/2 services run on m7i\.large.*each counted as its own.*share one.*lower than shown/);
    expect(both('m7i.large', 'c7i.large')).not.toMatch(/counted as its own/);
    expect(both('fargate', 'fargate')).not.toMatch(/counted as its own/);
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
  const traffic = (usage: string) => estimate(`cpu: 2, memory: 8Gi, storage: 20Gi, usage: { ${usage} }`);

  it('uses the free 100 GB first and then the AWS volume discounts', () => {
    expect(traffic('egress: 500Gi').awsEgressMonthlyUsd).toBeCloseTo(400 * 0.09, 2);
    // 20,480 GiB: 100 free, 10,240 at $0.09, the remaining 10,140 at $0.085.
    expect(traffic('egress: 20Ti').awsEgressMonthlyUsd).toBeCloseTo(10_240 * 0.09 + 10_140 * 0.085, 2);
  });

  it('keeps charging the customer for data their services still pull out of AWS', () => {
    const est = traffic('from_aws: 100Gi');
    expect(est.fromAwsStillPaidToAwsUsd).toBeCloseTo(9, 2);
    expect(est.totalLemnisMonthlyUsd).toBeCloseTo(est.services[0].lemnisMonthlyUsd + 9, 2);
  });
});

describe('3-year AWS commitments', () => {
  it('says so when AWS would be cheaper than LEMNIS', () => {
    const est = estimate('cpu: 8, memory: 32Gi, storage: 100Gi, gpu: { model: h100, count: 1 }');
    expect(est.totalAwsThreeYearMonthlyUsd).toBeCloseTo(2.97216 * HOURS + 8, 2);
    expect(est.totalAwsThreeYearMonthlyUsd).toBeLessThan(est.totalLemnisMonthlyUsd);
    expect(est.notes.join('\n')).toMatch(/3-year commitment.*\$2,177\.68 a month, 13% less than LEMNIS/);
  });

  it('otherwise says what LEMNIS would still save', () => {
    const est = estimate('cpu: 2, memory: 8Gi, storage: 20Gi');
    expect(est.notes.join('\n')).toMatch(/3-year commitment.*\$28\.61 a month.*LEMNIS would still save 16%/);
  });
});

describe('the promise of half the AWS price', () => {
  const SIZES = [['0.25', '512Mi'], ['1', '2Gi'], ['2', '4Gi'], ['3', '7Gi'], ['5', '11Gi'], ['16', '64Gi'], ['64', '512Gi']];

  it.each(SIZES)('sets a price limit the compute canister accepts for %s vCPU and %s', (cpu, memory) => {
    const [app] = estimate(`cpu: ${cpu}, memory: ${memory}, storage: 13Gi`).services;
    const awsHourly = usdToMicroUsd(app.awsMonthlyUsd / HOURS);
    expect(usdToMicroUsd(app.bidCapHourlyUsd) * 2n <= awsHourly).toBe(true);
  });

  it('never rounds a saving up', () => {
    for (const [cpu, memory] of SIZES) {
      const est = estimate(`cpu: ${cpu}, memory: ${memory}, storage: 13Gi`);
      const exact = (1 - est.totalLemnisMonthlyUsd / est.totalAwsMonthlyUsd) * 100;
      expect(est.totalSavedPercent).toBeLessThanOrEqual(exact);
    }
  });

  it('says so when a service saves less than half', () => {
    const est = estimate('cpu: 2, memory: 4Gi, today: { aws: t3a.medium }');
    expect(est.services[0].savedPercent).toBeLessThan(50);
    expect(est.services[0].belowTargetSavings).toBe(true);
    expect(est.notes.join('\n')).toMatch(/"app" is estimated to save less than 50%.*max_monthly_price/);
  });

  it("uses the customer's own price limit when they set one", () => {
    const [app] = estimate('cpu: 2, memory: 8Gi, max_monthly_price: 60').services;
    expect(app.bidCapMonthlyUsd).toBe(60);
  });
});
