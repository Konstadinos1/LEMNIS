export interface ManifestPreset {
  id: string;
  label: string;
  tagline: string;
  yaml: string;
}

export const MANIFEST_PRESETS: readonly ManifestPreset[] = [
  {
    id: 'saas-api',
    label: 'Web API',
    tagline: 'One API with 500 GiB of traffic a month, still reading 50 GiB from a database on AWS',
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
      aws: m7i.large
    usage:
      egress: 500Gi
      from_aws: 50Gi`,
  },
  {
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
      aws: m7i.large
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
        to: [gateway]`,
  },
  {
    id: 'microservices',
    label: 'API and worker',
    tagline: 'An API on EC2 and a background worker on AWS Fargate',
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
      aws: m7i.xlarge
    usage:
      egress: 1200Gi
      from_aws: 150Gi
  worker:
    image: ghcr.io/acme/commerce-worker:3.1.2
    cpu: 2
    memory: 4Gi
    storage: 15Gi
    today:
      aws: fargate`,
  },
];
