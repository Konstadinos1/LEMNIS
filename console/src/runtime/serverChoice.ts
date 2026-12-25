import { CLOUDS, CLOUD_IDS, type CloudId, DEFAULT_CLOUD, type LemnisManifest, cloudOf, parseLemnisYaml, runsOn } from '@lemnis/sdk';

/** The chosen cloud, and the server typed for each one, so that switching back loses nothing. */
export interface ServerChoice {
  readonly cloud: CloudId;
  readonly servers: Readonly<Record<CloudId, string>>;
}

export function firstChoice(cloud: CloudId = DEFAULT_CLOUD, server?: string): ServerChoice {
  const servers = CLOUD_IDS.map((id) => [id, id === cloud && server ? server : CLOUDS[id].typicalServer]);
  return { cloud, servers: Object.fromEntries(servers) as Record<CloudId, string> };
}

/** What a file already says: the first server it names, or else where its first service runs. */
export function choiceIn({ services }: LemnisManifest): ServerChoice {
  const origins = Object.values(services).map(runsOn);
  const { cloud, server } = origins.find((origin) => origin.server) ?? origins[0];
  return firstChoice(cloud, server);
}

export function cloudIn(yaml: string): CloudId {
  try {
    return choiceIn(parseLemnisYaml(yaml).manifest).cloud;
  } catch {
    return DEFAULT_CLOUD; // a file with mistakes cannot say
  }
}

export function chosenServer({ cloud, servers }: ServerChoice): string {
  return servers[cloud];
}

/** A name typed under the wrong cloud moves along, because the page says "Choose AWS above". */
export function switchCloud(choice: ServerChoice, cloud: CloudId): ServerChoice {
  const typed = chosenServer(choice);
  if (cloud === choice.cloud || cloudOf(typed) !== cloud) return { ...choice, cloud };
  return { cloud, servers: { ...choice.servers, [choice.cloud]: CLOUDS[choice.cloud].typicalServer, [cloud]: typed } };
}
