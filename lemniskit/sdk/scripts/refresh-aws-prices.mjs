/**
 * Rewrites src/pricing/aws-prices.generated.ts from Amazon's official public price
 * list (us-east-1, Linux): on-demand prices and the cheapest 3-year commitment.
 * No AWS account or credentials are needed.
 *
 *   npm run prices:refresh -w @lemnis/sdk
 *
 * Behind an HTTPS proxy, set NODE_USE_ENV_PROXY=1.
 */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const HOST = 'https://pricing.us-east-1.amazonaws.com';
const OFFERS = `${HOST}/offers/v1.0/aws`;
const REGION = 'us-east-1';
const OUTPUT = fileURLToPath(new URL('../src/pricing/aws-prices.generated.ts', import.meta.url));

const MAX_VCPU = 64; // the largest service LEMNIS accepts
const FAMILY = '(?:[cmr](?:5a?|6[ai]|7[ai]|8[ai])|[cmr][678]g|[cmr][78]i-flex|t(?:2|3a?|4g))';
const SIZE = '(?:nano|micro|small|medium|large|\\d*xlarge)';
const INSTANCE = new RegExp(`^${FAMILY}\\.${SIZE}$`);
// The smallest way to buy each GPU on AWS, and how many GPUs that machine has.
const GPU_MACHINES = { h100: { instance: 'p5.4xlarge', gpus: 1 }, a100: { instance: 'p4de.24xlarge', gpus: 8 } };
const FARGATE = {
  vcpu: 'USE1-Fargate-vCPU-Hours:perCPU',
  memory: 'USE1-Fargate-GB-Hours',
  storage: 'USE1-Fargate-EphemeralStorage-GB-Hours',
};
const GPU_INSTANCES = new Set(Object.values(GPU_MACHINES).map((m) => m.instance));

function parseCsvLine(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  return [...cells, cell];
}

/** Stream a price file and yield the rows whose raw line passes `mightMatch`, as objects. */
async function* priceRows(url, mightMatch) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  let header;
  for await (const line of createInterface({ input: Readable.fromWeb(response.body), crlfDelay: Infinity })) {
    if (!header) {
      if (/^"?SKU"?,/.test(line)) header = parseCsvLine(line);
    } else if (mightMatch(line)) {
      yield Object.fromEntries(parseCsvLine(line).map((value, i) => [header[i], value]));
    }
  }
  if (!header) throw new Error(`${url} has no header row; the file format changed`);
}

/** Record a price, refusing to guess when the list holds two different ones. */
function setPrice(prices, name, price) {
  const known = prices.get(name);
  if (known !== undefined && known !== price) {
    throw new Error(`${name} has two on-demand prices (${known} and ${price}); the row filter is too loose`);
  }
  prices.set(name, price);
}

async function publishedAt() {
  const response = await fetch(`${OFFERS}/AmazonEC2/current/region_index.json`);
  if (!response.ok) throw new Error(`The EC2 price index answered ${response.status}`);
  return (await response.json()).publicationDate.slice(0, 10);
}

async function readEc2() {
  const sizes = new Map();
  const hourly = new Map();
  let gp3;
  const rows = priceRows(`${OFFERS}/AmazonEC2/current/${REGION}/index.csv`, (l) => l.includes('"OnDemand"') && /"Linux"|gp3/.test(l));
  for await (const row of rows) {
    // Reserved rows also say "OnDemand", in their MarketOption column.
    if (row.TermType !== 'OnDemand') continue;
    const price = Number(row.PricePerUnit);
    if (row.usageType === 'EBS:VolumeUsage.gp3') gp3 = price;
    const isPlainLinux =
      row['Operating System'] === 'Linux' &&
      row.Tenancy === 'Shared' &&
      row['Pre Installed S/W'] === 'NA' &&
      row.CapacityStatus === 'Used' &&
      row['Region Code'] === REGION &&
      row.Unit === 'Hrs' &&
      price > 0;
    if (!isPlainLinux) continue;
    const name = row['Instance Type'];
    const vcpu = Number(row.vCPU);
    const isListed = INSTANCE.test(name) && vcpu <= MAX_VCPU;
    if (!isListed && !GPU_INSTANCES.has(name)) continue;
    setPrice(hourly, name, price);
    if (isListed) sizes.set(name, { vcpu, memoryGiB: Number(row.Memory.replace(/[^\d.]/g, '')) });
  }
  const instances = [...sizes].map(([name, size]) => [name, size.vcpu, size.memoryGiB, hourly.get(name)]);
  return { instances, hourly, gp3 };
}

/** Per usage type, the cheapest 3-year Savings Plan rate that needs no money upfront. */
async function readThreeYearRates() {
  const index = await (await fetch(`${HOST}/savingsPlan/v1.0/aws/AWSComputeSavingsPlan/current/region_index.json`)).json();
  const { versionUrl } = index.regions.find((r) => r.regionCode === REGION);
  const mightMatch = (l) => l.includes(',No Upfront,3,') && /BoxUsage:|USE1-Fargate/.test(l);
  const rates = new Map();
  for await (const row of priceRows(HOST + versionUrl.replace(/\.json$/, '.csv'), mightMatch)) {
    const isLinux = row.DiscountedOperation === 'RunInstances' || row.DiscountedServiceCode === 'AmazonECS';
    const isNoUpfront3Year = row.PurchaseOption === 'No Upfront' && row.LeaseContractLength === '3';
    if (!isLinux || !isNoUpfront3Year) continue;
    const rate = Number(row.DiscountedRate);
    if (rate < (rates.get(row.DiscountedUsageType) ?? Infinity)) rates.set(row.DiscountedUsageType, rate);
  }
  return rates;
}

/** The 3-year rate for a price row. AWS commits compute only, never storage or traffic. */
function threeYearRate(rates, usageType) {
  const rate = rates.get(usageType);
  if (rate === undefined) throw new Error(`No 3-year rate for ${usageType}; the price list format changed`);
  return rate;
}

async function readFargate() {
  const prices = new Map();
  for await (const row of priceRows(`${OFFERS}/AmazonECS/current/${REGION}/index.csv`, (l) => l.includes('USE1-Fargate'))) {
    if (row.TermType === 'OnDemand') setPrice(prices, row.usageType, Number(row.PricePerUnit));
  }
  return prices;
}

async function readTiers(offer, usageType) {
  const tiers = [];
  for await (const row of priceRows(`${OFFERS}/${offer}/current/${REGION}/index.csv`, (l) => l.includes(`"${usageType}"`))) {
    if (row.usageType !== usageType || row.TermType !== 'OnDemand') continue;
    const end = row.EndingRange === 'Inf' ? null : Number(row.EndingRange);
    tiers.push({ start: Number(row.StartingRange), upToGiB: end, perGiB: Number(row.PricePerUnit) });
  }
  return tiers.sort((a, b) => a.start - b.start).map(({ upToGiB, perGiB }) => ({ upToGiB, perGiB }));
}

function assertComplete(value, path = 'prices') {
  if (value === undefined || Number.isNaN(value)) throw new Error(`${path} is missing; the price list format changed`);
  if (value !== null && typeof value === 'object') {
    if (Array.isArray(value) && value.length === 0) throw new Error(`${path} is empty; the price list format changed`);
    for (const [key, inner] of Object.entries(value)) assertComplete(inner, `${path}.${key}`);
  }
}

const [published, ec2, threeYear, fargatePrices, s3Tiers, egressTiers] = await Promise.all([
  publishedAt(),
  readEc2(),
  readThreeYearRates(),
  readFargate(),
  readTiers('AmazonS3', 'TimedStorage-ByteHrs'),
  readTiers('AWSDataTransfer', 'DataTransfer-Out-Bytes'),
]);

const gpus = Object.fromEntries(
  Object.entries(GPU_MACHINES).map(([model, { instance, gpus: count }]) => [
    model,
    {
      instance,
      gpus: count,
      machineHourly: ec2.hourly.get(instance),
      threeYearMachineHourly: threeYearRate(threeYear, `BoxUsage:${instance}`),
    },
  ]),
);
const fargate = {
  vcpuHourly: fargatePrices.get(FARGATE.vcpu),
  gibHourly: fargatePrices.get(FARGATE.memory),
  storageGibHourly: fargatePrices.get(FARGATE.storage),
  threeYearVcpuHourly: threeYearRate(threeYear, FARGATE.vcpu),
  threeYearGibHourly: threeYearRate(threeYear, FARGATE.memory),
};
const prices = { fargate, gp3GibMonth: ec2.gp3, s3StandardGibMonth: s3Tiers[0]?.perGiB, egressTiers, gpus };
assertComplete({ published, instances: ec2.instances, ...prices });

const byNameThenSize = (a, b) => a[0].split('.')[0].localeCompare(b[0].split('.')[0]) || a[3] - b[3];
const instanceLines = ec2.instances
  .sort(byNameThenSize)
  .map(([n, v, m, p]) => `  ['${n}', ${v}, ${m}, ${p}, ${threeYearRate(threeYear, `BoxUsage:${n}`)}],`);

writeFileSync(
  OUTPUT,
  `// Generated by scripts/refresh-aws-prices.mjs from Amazon's official price list. Do not edit.
// ${HOST} · ${REGION} · on-demand Linux, USD.

export const AWS_PRICES_PUBLISHED = '${published}';

/** [instance type, vCPU, memory GiB, USD per hour, USD per hour on a 3-year no-upfront Savings Plan] */
export const AWS_INSTANCE_ROWS: ReadonlyArray<readonly [string, number, number, number, number]> = [
${instanceLines.join('\n')}
];

export const AWS_PRICES = ${JSON.stringify(prices, null, 2).replace(/"([a-z]\w*)":/gi, '$1:').replace(/"/g, "'")} as const;
`,
);
console.log(`Wrote ${ec2.instances.length} instance prices published ${published}.`);
console.log(JSON.stringify(prices));
