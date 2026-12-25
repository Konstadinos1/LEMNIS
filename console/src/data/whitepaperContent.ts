import {
  AKASH_DEFAULT_RATES,
  AKASH_PRICES_CHECKED_AT,
  AKASH_SAFETY_FACTOR,
  CLOUDS,
  DEFAULT_MARKUP_PERCENT,
  FILE_STORAGE_COMPARISON,
  GPU_CATALOG,
  MAX_MARKUP_PERCENT,
  type ReferenceWorkloadId,
  formatUsd,
  referenceEstimates,
} from '@lemnis/sdk';
import { formatDay } from '../runtime/format';

/** A short version of docs/ARCHITECTURE.md. Prices are computed, so they always match the estimator. */
export interface WhitepaperSection {
  id: string;
  title: string;
  summary: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
  table?: { headers: readonly string[]; rows: ReadonlyArray<readonly string[]> };
  showsPrices?: boolean;
  callout?: { title: string; body: string };
}

export const WHITEPAPER_VERSION = '3.2 (December 2026)';

const { gib: FILES_GIB, s3MonthlyUsd, icpMonthlyUsd } = FILE_STORAGE_COMPARISON;
const H100_BIDS = GPU_CATALOG.h100.akashHourlyUsd;
const saved = (id: ReferenceWorkloadId): string =>
  `${referenceEstimates().find((row) => row.id === id)?.clouds.aws.savedPercent}%`;

export const WHITEPAPER_SECTIONS: readonly WhitepaperSection[] = [
  {
    id: 'changes',
    title: 'What changed in this version',
    summary: 'Version 3.2 corrects numbers and claims from version 3.1.',
    paragraphs: ['Every price now comes from a named source with a date, and the text says what is built and what is not.'],
    bullets: [
      `A small web API saves ${saved('web-api')}, not 69%. It is now compared with the cheapest AWS server that fits, and Akash's processor, memory and disk prices come from Akash's own provider software.`,
      `An H100 saves ${saved('h100')}, not 58%. Version 3.1 used a GPU price without a source and counted only a quarter of the processor and memory cost.`,
      `Keeping ${FILES_GIB} GiB of files on the Internet Computer costs about ${formatUsd(icpMonthlyUsd)} a month, not $44.60.`,
      'The compute program now enforces the price limit itself. Before, a request could carry any limit.',
      'Claims of a security audit are gone. The programs have automated tests, but nobody outside the project has reviewed them yet.',
    ],
  },
  {
    id: 'overview',
    title: 'What LEMNIS is',
    summary: 'For teams whose AWS bill has outgrown their budget, and who cannot sign up for three years to get a discount.',
    paragraphs: [
      'You keep your Docker images and describe your services in one file, lemnis.yaml. LEMNIS uses two networks, each for what it does best.',
    ],
    table: {
      headers: ['Part', 'Runs on', 'Why there'],
      rows: [
        ['Accounts, permissions, price limits, billing', 'The Internet Computer', 'Public programs whose rules nobody can bend quietly'],
        ['Your containers and GPUs', 'Akash', 'Data centers bid for the work, which keeps prices low'],
        ['Your databases and files', 'Where they are today', 'Moving them would cost more than it saves'],
      ],
    },
  },
  {
    id: 'status',
    title: 'What works today',
    summary: 'LEMNIS is not open for customers yet.',
    paragraphs: [],
    table: {
      headers: ['Part', 'State'],
      rows: [
        ['Estimator and command line', 'Work today'],
        ['Demo console', 'Works with sample data in your browser'],
        ['The five Internet Computer programs', 'Built and tested, not launched'],
        ['Bridge that rents from Akash', 'Designed, not built'],
        ['Payments', 'Not built'],
        ['Security review by an outside expert', 'Not done yet'],
      ],
    },
  },
  {
    id: 'price-limit',
    title: 'Your price limit',
    summary: 'You never pay more than you agreed to. If nobody bids low enough, nothing runs.',
    paragraphs: [
      'Each deployment carries two numbers: what the service costs on AWS, and the most you will pay. The limit starts at half of the AWS price. You can raise it for one service with max_monthly_price if a smaller saving is fine with you.',
      'The bridge will publish your request on Akash, wait for bids and take the best one. The compute program checks the price again and refuses anything above your limit. The deployment then ends as failed, and shows the best bid it saw.',
      'At first the bridge holds the Akash wallet. Later the Internet Computer can sign the Akash transactions itself, so nobody has to be trusted with the key.',
    ],
  },
  {
    id: 'prices',
    title: 'Prices',
    summary: `AWS list prices for us-east-1, published ${formatDay(CLOUDS.aws.pricesPublished)}. Akash prices checked ${formatDay(AKASH_PRICES_CHECKED_AT)}.`,
    paragraphs: [
      `LEMNIS adds ${DEFAULT_MARKUP_PERCENT}% to the provider's price, and the billing program allows ${MAX_MARKUP_PERCENT}% at most. All prices below include it.`,
      `Akash prices are estimates until a provider bids. Processor, memory and disk use the defaults in Akash's provider software (${formatUsd(AKASH_DEFAULT_RATES.vcpuMonthUsd)} per vCPU and ${formatUsd(AKASH_DEFAULT_RATES.memoryGiBMonthUsd)} per GiB of memory a month) times ${AKASH_SAFETY_FACTOR} to be careful. H100 offers ranged from ${formatUsd(H100_BIDS.low)} to ${formatUsd(H100_BIDS.high)} an hour; we use ${formatUsd(H100_BIDS.typical)}.`,
    ],
    showsPrices: true,
    callout: {
      title: 'When AWS is cheaper',
      body: `An H100 costs less on AWS if you commit to three years. An A100 saves ${saved('a100')}, which is below our promise. Files belong on Amazon S3: ${FILES_GIB} GiB costs ${formatUsd(s3MonthlyUsd)} a month there. And if your containers still read from a database on AWS, AWS charges you for that traffic, so the estimate counts it as part of the LEMNIS price.`,
    },
  },
  {
    id: 'security',
    title: 'Security and privacy',
    summary: 'What the programs prevent, and what they cannot hide.',
    paragraphs: [
      'The automated tests compile the real programs and call them as an owner, a stranger and someone who is not signed in. A stranger cannot spend your balance, read your private files or change your records, and someone who is not signed in can change nothing and read nothing private.',
      'Some things cannot be hidden. The companies that run Internet Computer nodes can read what the programs store, and an Akash provider can read what your container receives. Never put passwords or keys in lemnis.yaml: LEMNIS warns you when a setting looks like one. Keep them in a secrets manager that your container calls when it starts.',
    ],
  },
  {
    id: 'governance',
    title: 'Governance',
    summary: 'Who can change the rules, now and later.',
    paragraphs: [
      'Today the project owner controls the programs. The markup ceiling and the list of programs that may charge accounts are public. There is no token, and there will be none before the product works for paying customers.',
      'After that, control is planned to move to a community vote on the Internet Computer with these thresholds:',
    ],
    table: {
      headers: ['Decision', 'Must take part', 'Must agree', 'Waiting time'],
      rows: [
        ['Change a setting', '5%', 'More than half', '24 hours'],
        ['Replace a program', '10%', '66%', '7 days'],
        ['Spend from the treasury', '10%', '60%', '48 hours'],
        ['Emergency pause', 'Security council', '7 of 11', 'None, but the community must confirm it within 48 hours'],
      ],
    },
  },
];
