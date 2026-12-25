import { HOURS_PER_MONTH, formatUsd, microUsdToUsd } from '@lemnis/sdk';

const TRILLION = 1e12;

export function formatMicroUsd(microUsd: number): string {
  return formatUsd(microUsdToUsd(microUsd));
}

export function formatMonthly(hourlyMicroUsd: number): string {
  return formatMicroUsd(hourlyMicroUsd * HOURS_PER_MONTH);
}

export function formatCycles(cycles: number): string {
  return `${(cycles / TRILLION).toFixed(2)} trillion`;
}

export function countOf(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;
}

/** '2026-12-24' becomes 'Dec 24, 2026'. */
export function formatDay(isoDay: string): string {
  return new Date(isoDay).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
}
