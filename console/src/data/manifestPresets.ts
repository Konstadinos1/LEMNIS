import { CLOUDS, type CloudId } from '@lemnis/sdk';

export interface ManifestPreset {
  id: string;
  label: string;
  tagline: string;
  yaml: string;
}

/** What the shop runs on. Only AWS has a container service LEMNIS knows the prices of. */
const SHOP: Readonly<Record<CloudId, { tagline: string; server: string; worker: string }>> = {
  aws: {
    tagline: 'An API on EC2 and a background worker on AWS Fargate',
    server: 'm7i.xlarge',
    worker: '\n      aws: fargate',
  },
  azure: { tagline: 'An API and a background worker on Azure', server: 'D4as_v5', worker: ' azure' },
  google: { tagline: 'An API and a background worker on Google Cloud', server: 'e2-standard-4', worker: ' google' },
};

/** The examples, as somebody would write them whose services run on this cloud. */
export function manifestPresets(cloud: CloudId): readonly ManifestPreset[] {
  return [saasApi(cloud), h100Inference(cloud), microservices(cloud)];
}

/** An example nobody has changed moves along to the next cloud. A visitor's own file stays as it is. */
export function followCloud(yaml: string, from: CloudId, to: CloudId): string {
  const example = manifestPresets(from).findIndex((preset) => preset.yaml === yaml);
  return example === -1 ? yaml : manifestPresets(to)[example].yaml;
}

function saasApi(cloud: CloudId): ManifestPreset {
  const { name, typicalServer } = CLOUDS[cloud];
  return {
    id: 'saas-api',
    label: 'Web API',
    tagline: `One API with 500 GiB of traffic a month, still reading 50 GiB from a database on ${name}`,
    yaml: `version: "1"
project: acme-saas-api
region: us-east
services:
  api:
    image: ghcr.io/acme/saas-api:2.4.1
    cpu: 2
    memory: 8Gi
    storage: 20Gi
    expose:
      - port: 8080
        as: 80
    env:
      NODE_ENV: production
      LOG_LEVEL: info
    today:
      ${cloud}: ${typicalServer}
    usage:
      egress: 500Gi
      from_${cloud}: 50Gi`,
  };
}

function h100Inference(cloud: CloudId): ManifestPreset {
  return {
    id: 'h100-inference',
    label: 'H100 inference',
    tagline: 'A public gateway in front of a private language model on one NVIDIA H100',
    yaml: `version: "1"
project: neural-inference
region: us-east
services:
  gateway:
    image: ghcr.io/acme/inference-gateway:1.8.0
    cpu: 2
    memory: 8Gi
    storage: 20Gi
    expose:
      - port: 8080
        as: 80
    env:
      UPSTREAM_MODE: streaming
    today:
      ${cloud}: ${CLOUDS[cloud].typicalServer}
    usage:
      egress: 800Gi
  vllm:
    image: vllm/vllm-openai:v0.6.4
    cpu: 8
    memory: 32Gi
    storage: 120Gi
    gpu:
      model: h100
      count: 1
    expose:
      - port: 8000
        to: [gateway]
    today: ${cloud}`,
  };
}

function microservices(cloud: CloudId): ManifestPreset {
  const { tagline, server, worker } = SHOP[cloud];
  return {
    id: 'microservices',
    label: 'API and worker',
    tagline,
    yaml: `version: "1"
project: commerce-core
region: eu-west
services:
  api:
    image: ghcr.io/acme/commerce-api:3.1.2
    cpu: 4
    memory: 16Gi
    storage: 40Gi
    expose:
      - port: 3000
        as: 80
    today:
      ${cloud}: ${server}
    usage:
      egress: 1200Gi
      from_${cloud}: 150Gi
  worker:
    image: ghcr.io/acme/commerce-worker:3.1.2
    cpu: 2
    memory: 4Gi
    storage: 15Gi
    today:${worker}`,
  };
}
