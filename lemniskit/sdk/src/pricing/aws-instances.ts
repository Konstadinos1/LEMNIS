import { AWS_INSTANCE_ROWS } from './aws-prices.generated.js';

export interface AwsInstance {
  readonly id: string;
  readonly vcpu: number;
  readonly memoryGiB: number;
  readonly hourlyUsd: number;
  /** On the cheapest 3-year Savings Plan with nothing upfront. */
  readonly threeYearHourlyUsd: number;
  readonly burstable: boolean;
  readonly arm: boolean;
}

export const AWS_INSTANCES: readonly AwsInstance[] = AWS_INSTANCE_ROWS.map(
  ([id, vcpu, memoryGiB, hourlyUsd, threeYearHourlyUsd]) => ({
    id,
    vcpu,
    memoryGiB,
    hourlyUsd,
    threeYearHourlyUsd,
    burstable: /^t\d/.test(id),
    arm: /^[a-z]+\d+g/.test(id),
  }),
);

/** What today.aws accepts besides an instance type. */
export const FARGATE = 'fargate';

const MAX_SUGGESTIONS = 4;

export function findAwsInstance(name: string): AwsInstance | undefined {
  const id = name.toLowerCase().trim();
  return AWS_INSTANCES.find((inst) => inst.id === id);
}

/** The nearest instance types LEMNIS has a price for: the same family, or the same size next to it. */
export function closestInstances(name: string): string[] {
  const [family, size = ''] = name.toLowerCase().trim().split('.');
  return AWS_INSTANCES.filter((inst) => inst.id.startsWith(family.slice(0, 2)))
    .filter((inst) => inst.id.startsWith(`${family}.`) || inst.id.endsWith(`.${size}`))
    .slice(0, MAX_SUGGESTIONS)
    .map((inst) => inst.id);
}

export function unknownInstanceMessage(name: string): string {
  const suggestion = closestInstances(name).join(', ');
  return (
    `unknown AWS instance "${name}". ${suggestion ? `Did you mean ${suggestion}? ` : ''}` +
    `LEMNIS knows ${FARGATE} and the C, M, R and T families up to 64 vCPU. ` +
    'Remove today.aws to compare against the cheapest instance that fits'
  );
}

/**
 * The cheapest AWS instance that fits, so the comparison never flatters LEMNIS.
 * Burstable instances slow down under steady load and ARM ones need a different image.
 */
export function cheapestAwsFit(vcpu: number, memoryGiB: number): AwsInstance {
  const fits = AWS_INSTANCES.filter(
    (inst) => !inst.burstable && !inst.arm && inst.vcpu >= vcpu && inst.memoryGiB >= memoryGiB,
  );
  if (fits.length === 0) throw new Error(`No AWS instance LEMNIS knows has ${vcpu} vCPU and ${memoryGiB} GiB of memory.`);
  return fits.reduce((best, inst) => (inst.hourlyUsd < best.hourlyUsd ? inst : best));
}
