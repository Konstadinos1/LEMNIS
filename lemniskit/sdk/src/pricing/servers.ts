import { orList, withArticle } from '../words.js';
import { CLOUDS, CLOUD_IDS, type CloudId, type CloudServer } from './clouds.js';

const MAX_SUGGESTIONS = 4;
const MAX_TYPOS = 2;
/** Shorter names have to match better: with two typos allowed, "F1" would be close to nothing at all. */
const LETTERS_PER_TYPO = 3;

export function findServer(cloud: CloudId, name: string): CloudServer | undefined {
  const wanted = plainName(cloud, name);
  return CLOUDS[cloud].servers.find(({ id }) => id.toLowerCase() === wanted);
}

/** Whether this names a service that bills containers by their size, such as AWS Fargate. */
export function isContainerService(cloud: CloudId, name: string): boolean {
  return CLOUDS[cloud].containerService?.id === plainName(cloud, name);
}

export function isKnownServer(cloud: CloudId, name: string): boolean {
  return isContainerService(cloud, name) || findServer(cloud, name) !== undefined;
}

/** Whether this looks like a server with a GPU. Its price depends on the GPU, so it is on no server list. */
export function isGpuServer(cloud: CloudId, name: string): boolean {
  return CLOUDS[cloud].gpuServerNames.test(plainName(cloud, name));
}

/** Which cloud a server or service belongs to, if LEMNIS has a price for it. */
export function cloudOf(name: string): CloudId | undefined {
  return CLOUD_IDS.find((cloud) => isKnownServer(cloud, name));
}

export function serverNames(cloud: CloudId): string[] {
  const { containerService, servers } = CLOUDS[cloud];
  return [...(containerService ? [containerService.id] : []), ...servers.map(({ id }) => id)];
}

/** Every name this could still become. A half-typed name is unfinished, not wrong. */
export function completionsOf(cloud: CloudId, typed: string): string[] {
  const start = plainName(cloud, typed);
  if (CLOUDS[cloud].namePrefix?.toLowerCase().startsWith(start)) return serverNames(cloud);
  return serverNames(cloud).filter((id) => id.toLowerCase().startsWith(start));
}

/**
 * The names closest to one LEMNIS has no price for. The first letter has to match,
 * because it says what kind of machine it is: an i3.large is nothing like a t3.large.
 */
export function closestServers(cloud: CloudId, name: string): string[] {
  const wanted = plainName(cloud, name);
  if (wanted === '') return [];
  const sameKind = serverNames(cloud).filter((id) => id[0].toLowerCase() === wanted[0]);
  const withoutExtras = sameKind.filter((id) => wanted.startsWith(id.toLowerCase()) && /^[^a-z\d]/.test(wanted.slice(id.length)));
  const options = [withoutExtras, fewestTypos(wanted, sameKind), completionsOf(cloud, name)];
  return (options.find((names) => names.length > 0) ?? []).slice(0, MAX_SUGGESTIONS);
}

/** Of equally close names the shortest comes first, because it is the plainest machine. */
function fewestTypos(wanted: string, names: string[]): string[] {
  const typosAllowed = Math.min(MAX_TYPOS, Math.floor(wanted.length / LETTERS_PER_TYPO));
  const typosIn = new Map(names.map((id) => [id, editDistance(wanted, id.toLowerCase())]));
  const fewest = Math.min(typosAllowed, ...typosIn.values());
  return names.filter((id) => typosIn.get(id) === fewest).sort((a, b) => a.length - b.length);
}

export function unknownServerMessage(cloud: CloudId, name: string): string {
  const { name: cloudName, families } = CLOUDS[cloud];
  const owner = cloudOf(name);
  if (owner && owner !== cloud) {
    const kind = isContainerService(owner, name) ? 'service' : 'server';
    return `"${name.trim()}" is ${withArticle(CLOUDS[owner].name)} ${kind}, not ${withArticle(cloudName)} server`;
  }
  if (isGpuServer(cloud, name)) {
    return (
      `"${name.trim()}" is ${withArticle(cloudName)} GPU server, and those are compared by GPU: ` +
      'add "gpu: { model: h100, count: 1 }" to the service'
    );
  }
  const close = closestServers(cloud, name);
  const suggestion = close.length > 0 ? `Did you mean ${orList(close)}? ` : '';
  return `unknown ${cloudName} server "${name.trim()}". ${suggestion}LEMNIS knows ${families}`;
}

/**
 * The cheapest server that fits, so the comparison never flatters LEMNIS. Burstable
 * servers slow down under steady load and ARM ones need a different image.
 */
export function cheapestFit(cloud: CloudId, vcpu: number, memoryGiB: number): CloudServer {
  const fits = CLOUDS[cloud].servers.filter(
    (server) => !server.burstable && !server.arm && server.vcpu >= vcpu && server.memoryGiB >= memoryGiB,
  );
  if (fits.length === 0) {
    throw new Error(`No ${CLOUDS[cloud].name} server LEMNIS knows has ${vcpu} vCPU and ${memoryGiB} GiB of memory.`);
  }
  return fits.reduce((best, server) => (server.hourlyUsd < best.hourlyUsd ? server : best));
}

/** "Standard D2as v5 (2 vcpus, 8 GiB memory)", as the Azure portal shows it, is d2as_v5. */
function plainName(cloud: CloudId, name: string): string {
  const plain = name.replace(/\(.*/, '').trim().toLowerCase().replace(/\s+/g, '_');
  const prefix = CLOUDS[cloud].namePrefix?.toLowerCase();
  return prefix && plain.startsWith(prefix) ? plain.slice(prefix.length) : plain;
}

/** How many letters to add, drop or change to turn one name into the other. */
function editDistance(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= to.length; j += 1) {
      const changed = row[j - 1] + (from[i - 1] === to[j - 1] ? 0 : 1);
      next.push(Math.min(changed, row[j] + 1, next[j - 1] + 1));
    }
    row = next;
  }
  return row[to.length];
}
