import yaml from 'js-yaml';
import { CLOUDS, type CloudId, DEFAULT_CLOUD } from '../pricing/clouds.js';
import { findServer, isContainerService, unknownServerMessage } from '../pricing/servers.js';
import { MAX_SLUG_LENGTH, MIN_PROJECT_LENGTH } from './manifest.js';

const FALLBACK_PROJECT = 'my-lemnis-app';
const COMMENT_COLUMN = 31;
/** A service such as Fargate has no server size to copy. */
const CONTAINER_SIZE = { vcpu: 2, memoryGiB: 8 };

export interface StarterOptions {
  cloud?: CloudId;
  /** What it runs on today, as that cloud names it. A typical web server when left out. */
  server?: string;
  storageGiB?: number;
  /** Monthly traffic to the internet. */
  egressGiB?: number;
  /** Monthly data the service would still read from that cloud. */
  readBackGiB?: number;
}

/** A commented lemnis.yaml sized like the server the customer runs today. */
export function createStarterManifestYaml(
  projectName: string,
  { cloud = DEFAULT_CLOUD, server, storageGiB = 20, egressGiB = 500, readBackGiB = 50 }: StarterOptions = {},
): string {
  const { name, containerService, dataServices } = CLOUDS[cloud];
  const { id, vcpu, memoryGiB } = sizeToCopy(cloud, server ?? CLOUDS[cloud].typicalServer);
  return `version: "1"
project: ${starterProjectName(projectName)}
${withComment('region: us-east', 'near your users, or your data')}
services:
  api:
${withComment('    image: nginx:1.27', 'your container image')}
    cpu: ${vcpu}
    memory: ${inYaml(memoryGiB)}
    storage: ${storageGiB}Gi
    expose:
${withComment('      - port: 80', 'the port your container listens on')}
${withComment('        as: 80', 'publish it on the internet')}
${withComment('    env:', 'never put passwords or keys here')}
      LOG_LEVEL: info
${withComment('    today:', `not sure? write "today: ${cloud}"`)}
${withComment(`      ${cloud}: ${id}`, `what it runs on now${containerService ? `, or "${containerService.id}"` : ''}`)}
    usage:
${withComment(`      egress: ${egressGiB}Gi`, 'monthly traffic to the internet')}
${withComment(`      from_${cloud}: ${readBackGiB}Gi`, `monthly data it still reads from ${name} (${dataServices})`)}
`;
}

function sizeToCopy(cloud: CloudId, server: string): { id: string; vcpu: number; memoryGiB: number } {
  const { containerService } = CLOUDS[cloud];
  if (containerService && isContainerService(cloud, server)) return { id: containerService.id, ...CONTAINER_SIZE };
  const known = findServer(cloud, server);
  if (!known) throw new Error(unknownServerMessage(cloud, server));
  return known;
}

/** Some small servers have 0.5 or 1.7 GiB, which reads better in Mi. */
function inYaml(memoryGiB: number): string {
  return Number.isInteger(memoryGiB) ? `${memoryGiB}Gi` : `${Math.round(memoryGiB * 1024)}Mi`;
}

function starterProjectName(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '');
  // dump() adds the quotes a name like 2026 or true needs to stay text.
  return yaml.dump(slug.length >= MIN_PROJECT_LENGTH ? slug : FALLBACK_PROJECT).trim();
}

function withComment(line: string, comment: string): string {
  return `${line.padEnd(COMMENT_COLUMN)}# ${comment}`;
}
