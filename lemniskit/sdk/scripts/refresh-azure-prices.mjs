/**
 * Rewrites src/pricing/azure-prices.generated.ts from Microsoft's public price list: what
 * Azure charges in East US for its ordinary servers (Linux), pay as you go and over three
 * years, and for a disk and traffic. No Azure account is needed.
 *
 * That list has no sizes. Processors and memory come from two public lists made from Azure's
 * own data. A server that neither of them knows yet is left out and named at the end.
 *
 *   npm run prices:refresh -w @lemnis/sdk
 *
 * Behind an HTTPS proxy, set NODE_USE_ENV_PROXY=1.
 */
import {
  HOURS_PER_MONTH,
  MAX_VCPU,
  asTypeScript,
  assertComplete,
  download,
  printDifferences,
  rowsAsTypeScript,
  secondList,
  setPrice,
  writePriceFile,
} from './shared.mjs';

const HOST = 'https://prices.azure.com';
const API_VERSION = '2023-01-01-preview'; // the only one that includes savings plans
/** Kubernetes knows new servers long before the second price list does. */
const NEWER_SIZES =
  'https://raw.githubusercontent.com/kubernetes/autoscaler/master/cluster-autoscaler/cloudprovider/azure/azure_instance_types.go';
const REGION = 'eastus';
const PREFIX = 'Standard_'; // in front of every name, and left out on bills
const THREE_YEARS = '3 Years';
const HOURS_IN_THREE_YEARS = 3 * 365 * 24;
const MIB_PER_GIB = 1_024;

// No GPU machines, no built-in data disks (a "d" after the size) and no cut-down processors (E4-2s).
const SERVER =
  /^(?:A\d+m?_v2|B\d+[ap]?[lt]?m?s(?:_v2)?|DS?\d+_v2|D\d+[ap]?l?s?_v[3-9]|E\d+[ap]?s?_v[3-9]|F\d+s?|F\d+s_v2|F\d+a[lm]?s_v[6-9])$/;
const GPU_MACHINES = { h100: { instance: 'NC40ads_H100_v5', gpus: 1 }, a100: { instance: 'NC24ads_A100_v4', gpus: 1 } };
const SSD = "productName eq 'Azure Premium SSD v2' and meterName eq 'Premium LRS Provisioned Capacity'";
/** Azure's name for each way out to the internet: over the public internet, or over Microsoft's own network. */
const ROUTES = { cheapest: 'Bandwidth - Routing Preference: Internet', default: 'Rtn Preference: MGN' };

const plainName = (row) => row.armSkuName.replace(PREFIX, '');
/** D2as_v5 and D4as_v5 are one family. */
const familyOf = (name) => name.replace(/\d+/, '');
const rounded = (usd) => Number(usd.toFixed(8));

/** Every row for East US that passes the filter. The list comes in pages. */
async function priceRows(filter) {
  const rows = [];
  const query = `api-version=${API_VERSION}&$filter=${encodeURIComponent(`armRegionName eq '${REGION}' and ${filter}`)}`;
  for (let url = `${HOST}/api/retail/prices?${query}`; url; ) {
    const page = await (await download(url)).json();
    rows.push(...page.Items);
    url = page.NextPageLink;
  }
  return rows;
}

/**
 * No Windows, no spare capacity that Azure can take back, and no server bought through another
 * service. Microsoft's list also has a few test rows, which have no name.
 */
const isPlainLinux = ({ armSkuName, productName, skuName }) =>
  armSkuName.startsWith(PREFIX) &&
  !/Windows|Cloud ?Services|Dedicated Host/.test(productName) &&
  !/Spot|Low Priority/.test(skuName);

/** The price per hour without a contract, and over three years the cheaper of a reservation and the savings plan. */
async function readServerPrices() {
  const servers = "serviceName eq 'Virtual Machines' and priceType eq";
  const [listed, reserved] = await Promise.all([
    priceRows(`${servers} 'Consumption'`),
    priceRows(`${servers} 'Reservation' and reservationTerm eq '${THREE_YEARS}'`),
  ]);
  const hourly = new Map();
  const planned = new Map();
  const reservations = new Map();
  for (const row of listed.filter(isPlainLinux)) {
    const plan = row.savingsPlan?.find(({ term }) => term === THREE_YEARS);
    setPrice(hourly, plainName(row), row.retailPrice);
    if (plan) planned.set(plainName(row), plan.retailPrice);
  }
  // A reservation is listed at its price for all three years. Paid monthly, the total is the same.
  for (const row of reserved.filter(isPlainLinux)) setPrice(reservations, plainName(row), row.retailPrice / HOURS_IN_THREE_YEARS);
  const threeYear = (name) => {
    const offers = [reservations.get(name), planned.get(name)].filter((usd) => usd !== undefined);
    return offers.length > 0 ? rounded(Math.min(...offers)) : null;
  };
  return { hourly, threeYear };
}

/** Kubernetes leaves out half GiBs, so the second list goes first where it has the server. */
async function readSizes(second) {
  const source = await (await download(NEWER_SIZES)).text();
  const newer = source.matchAll(/InstanceType: +"([^"]+)",\s+SkuFamily: .*\s+VCPU: +(\d+),\s+MemoryMb: +(\d+)/g);
  return new Map([
    ...[...newer].map(([, name, vcpu, mib]) => [name, { vcpu: Number(vcpu), memoryGiB: Number(mib) / MIB_PER_GIB }]),
    ...[...second].map(([name, row]) => [name, { vcpu: Number(row.vCPUs), memoryGiB: Number(row.MemoryGiB) }]),
  ]);
}

/** "From 100 GB on, $0.08" becomes "up to 10,100 GiB, $0.08". Steps that change nothing are left out. */
function tiersOf(rows) {
  const steps = rows
    .map(({ tierMinimumUnits, retailPrice }) => ({ from: tierMinimumUnits, perGiB: retailPrice }))
    .sort((a, b) => a.from - b.from)
    .filter(({ perGiB }, i, all) => perGiB !== all[i - 1]?.perGiB);
  return steps.map(({ perGiB }, i) => ({ upToGiB: steps[i + 1]?.from ?? null, perGiB }));
}

const [second, { hourly, threeYear }, ssd, traffic] = await Promise.all([
  secondList('azure', REGION),
  readServerPrices(),
  priceRows(SSD),
  priceRows("serviceName eq 'Bandwidth' and meterName eq 'Standard Data Transfer Out'"),
]);
const sizes = await readSizes(second);

const isSmallEnough = (name) => Number(name.match(/\d+/)[0]) <= MAX_VCPU;
const listed = [...hourly.keys()].filter((name) => SERVER.test(name) && isSmallEnough(name));
const withoutSize = listed.filter((name) => !sizes.has(PREFIX + name));
const rows = listed
  .filter((name) => sizes.has(PREFIX + name))
  .map((name) => [name, sizes.get(PREFIX + name).vcpu, sizes.get(PREFIX + name).memoryGiB, hourly.get(name), threeYear(name)]);

const gpus = Object.fromEntries(
  Object.entries(GPU_MACHINES).map(([model, machine]) => [
    model,
    { ...machine, machineHourly: hourly.get(machine.instance), threeYearMachineHourly: threeYear(machine.instance) },
  ]),
);
const onRoute = (route) => tiersOf(traffic.filter(({ productName }) => productName === route));
const prices = {
  diskGibMonth: rounded(ssd[0]?.retailPrice * HOURS_PER_MONTH),
  egressTiers: onRoute(ROUTES.cheapest),
  defaultEgressTiers: onRoute(ROUTES.default),
  gpus,
};
const today = new Date().toISOString().slice(0, 10);
assertComplete({ rows, ...prices });

writePriceFile(
  'azure',
  `// Generated by scripts/refresh-azure-prices.mjs from Microsoft's public price list. Do not edit.
// ${HOST} · East US · Linux, USD.

/** The day these prices were read. The list has no date of its own and always holds the current ones. */
export const AZURE_PRICES_PUBLISHED = '${today}';

/** [size, vCPU, memory GiB, USD per hour, USD per hour over three years with nothing upfront, or null] */
export const AZURE_SERVER_ROWS: ReadonlyArray<readonly [string, number, number, number, number | null]> = [
${rowsAsTypeScript(rows, familyOf)}
];

export const AZURE_PRICES = ${asTypeScript(prices)} as const;
`,
);
console.log(`Wrote ${rows.length} Azure prices of ${today}.`);
if (withoutSize.length > 0) console.log(`Left out, because no list says how big they are yet: ${withoutSize.sort().join(' ')}`);
printDifferences(rows.map(([name, , , usd]) => [PREFIX + name, usd]), second);
