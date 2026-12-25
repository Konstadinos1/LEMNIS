import { CLOUDS, CLOUD_IDS, type CloudId, DEFAULT_CLOUD, cloudOf } from '@lemnis/sdk';

/** The chosen cloud, and the server typed for each one, so that switching back loses nothing. */
export interface ServerChoice {
  readonly cloud: CloudId;
  readonly servers: Readonly<Record<CloudId, string>>;
}

export function firstChoice(cloud: CloudId = DEFAULT_CLOUD, server?: string): ServerChoice {
  const servers = CLOUD_IDS.map((id) => [id, id === cloud && server ? server : CLOUDS[id].typicalServer]);
  return { cloud, servers: Object.fromEntries(servers) as Record<CloudId, string> };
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
