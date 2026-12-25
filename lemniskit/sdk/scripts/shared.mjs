/** What the three price scripts have in common: reading lists, checking them, writing the result. */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

export const HOURS_PER_MONTH = 730;
export const MAX_VCPU = 64; // the largest service LEMNIS accepts

// SkyPilot collects the same prices on its own, so a mistake in one list shows up in the other.
const SECOND_LIST = 'https://raw.githubusercontent.com/skypilot-org/skypilot-catalog/master/catalogs/v8';
const NOTABLE_DIFFERENCE = 0.005;

export async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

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
export async function* csvRows(url, { firstColumn, mightMatch = () => true }) {
  const { body } = await download(url);
  const isHeader = new RegExp(`^"?${firstColumn}"?,`);
  let header;
  for await (const line of createInterface({ input: Readable.fromWeb(body), crlfDelay: Infinity })) {
    if (!header) {
      if (isHeader.test(line)) header = parseCsvLine(line);
    } else if (mightMatch(line)) {
      yield Object.fromEntries(parseCsvLine(line).map((value, i) => [header[i], value]));
    }
  }
  if (!header) throw new Error(`${url} has no header row; the file format changed`);
}

/** The second list's servers in one region, by name. Its rows for GPU machines leave out the GPU. */
export async function secondList(cloud, region) {
  const servers = new Map();
  for await (const row of csvRows(`${SECOND_LIST}/${cloud}/vms.csv`, { firstColumn: 'InstanceType' })) {
    if (row.Region === region && row.Price && row.InstanceType) servers.set(row.InstanceType, row);
  }
  return servers;
}

/** Record a price, refusing to guess when the list holds two different ones. */
export function setPrice(prices, name, price) {
  const known = prices.get(name);
  if (known !== undefined && known !== price) {
    throw new Error(`${name} has two prices (${known} and ${price}); the row filter is too loose`);
  }
  prices.set(name, price);
}

/** Prints every price on which the two lists disagree, for a person to look at before committing. */
export function printDifferences(prices, second) {
  const both = prices.filter(([name]) => second.has(name));
  const different = both.filter(([name, usd]) => Math.abs(usd / Number(second.get(name).Price) - 1) > NOTABLE_DIFFERENCE);
  console.log(`${both.length} of ${prices.length} prices are also in the second list, and ${different.length} of them differ:`);
  for (const [name, usd] of different) console.log(`  ${name}: ${usd} here, ${second.get(name).Price} there`);
}

export function assertComplete(value, path = 'prices') {
  if (value === undefined || Number.isNaN(value)) throw new Error(`${path} is missing; the price list format changed`);
  if (value !== null && typeof value === 'object') {
    if (Array.isArray(value) && value.length === 0) throw new Error(`${path} is empty; the price list format changed`);
    for (const [key, inner] of Object.entries(value)) assertComplete(inner, `${path}.${key}`);
  }
}

/** Server rows as TypeScript, smallest price first within a family. */
export function rowsAsTypeScript(rows, familyOf) {
  return [...rows]
    .sort((a, b) => familyOf(a[0]).localeCompare(familyOf(b[0])) || a[3] - b[3])
    .map(([name, ...numbers]) => `  ['${name}', ${numbers.map(String).join(', ')}],`)
    .join('\n');
}

export function asTypeScript(value) {
  return JSON.stringify(value, null, 2).replace(/"([a-z]\w*)":/gi, '$1:').replace(/"/g, "'");
}

export function writePriceFile(cloud, content) {
  writeFileSync(fileURLToPath(new URL(`../src/pricing/${cloud}-prices.generated.ts`, import.meta.url)), content);
}
