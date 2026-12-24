import yaml from 'js-yaml';
import { z } from 'zod';
import { FARGATE, findAwsInstance, unknownInstanceMessage } from '../pricing/aws-instances.js';
import { GPU_MODELS } from '../pricing/catalog.js';

const SIZE_PATTERN = /^(\d+(?:\.\d+)?)(Mi|Gi|Ti)$/i;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_SLUG_LENGTH = 63;
const MIN_PROJECT_LENGTH = 2;
// js-yaml merges `<<` keys for this tag; its JSON schema leaves the type out.
const YAML_MERGE = new yaml.Type('tag:yaml.org,2002:merge', { kind: 'scalar', resolve: (data) => data === '<<' });
const YAML_SCHEMA = yaml.JSON_SCHEMA.extend({ implicit: [YAML_MERGE] });
const SUSPICIOUS_SECRET_KEY = /(SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE_KEY|API_KEY|DATABASE_URL|AUTH_KEY)/i;

/** Convert Kubernetes-style byte size string (e.g. "512Mi", "8Gi", "1Ti") into MiB. */
export function parseSizeToMiB(raw: string): number {
  const match = SIZE_PATTERN.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid size "${raw}". Expected suffixes Mi, Gi, or Ti (e.g. "512Mi", "8Gi").`);
  }
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 'mi') return Math.round(value);
  if (unit === 'gi') return Math.round(value * 1024);
  return Math.round(value * 1024 * 1024);
}

/** Limits in protocol-28/compute/main.mo, so `validate` never accepts what the canister refuses. */
export const SERVICE_LIMITS = {
  minCpu: 0.1,
  maxCpu: 64,
  minMemoryMiB: 128,
  maxMemoryMiB: 512 * 1024,
  maxStorageMiB: 2 * 1024 * 1024,
  maxGpus: 8,
} as const;

const SIZE_HINT = 'needs a unit: Mi, Gi or Ti, for example 8Gi or 512Mi';

const SizeSchema = z
  .string({ error: ({ input }) => (input == null ? undefined : SIZE_HINT) })
  .refine((val) => SIZE_PATTERN.test(val.trim()), { message: SIZE_HINT });

const sizeBetween = (minMiB: number, maxMiB: number, message: string) =>
  SizeSchema.refine((val) => {
    if (!SIZE_PATTERN.test(val.trim())) return true; // reported by SizeSchema
    const mib = parseSizeToMiB(val);
    return mib >= minMiB && mib <= maxMiB;
  }, { message });

const MemorySchema = sizeBetween(SERVICE_LIMITS.minMemoryMiB, SERVICE_LIMITS.maxMemoryMiB, 'must be between 128Mi and 512Gi');
const StorageSchema = sizeBetween(0, SERVICE_LIMITS.maxStorageMiB, 'must be at most 2Ti');

const ExposeSchema = z.object({
  port: z.number().int().min(1).max(65535),
  as: z.number().int().min(1).max(65535).optional(),
  to: z.array(z.string().min(1)).optional(),
}).strict().superRefine((rule, ctx) => {
  // Publishing a port by default would put, say, a database on the internet by accident.
  if (rule.as === undefined && !rule.to?.length) {
    ctx.addIssue({
      code: 'custom',
      message: `port ${rule.port} needs "as" to publish it on the internet (as: 80) or "to" to share it with your own services (to: [api])`,
    });
  }
});

const GpuSchema = z.object({
  model: z.enum(GPU_MODELS, {
    message: `use ${GPU_MODELS.join(' or ')}. Other GPUs have no published Akash price to check a saving against yet`,
  }),
  count: z.number().int().min(1).max(SERVICE_LIMITS.maxGpus),
}).strict();

const UsageSchema = z.object({
  egress: SizeSchema.optional(),
  from_aws: SizeSchema.optional(),
}).strict();

const ServiceSchema = z.object({
  image: z.string().min(3).max(256),
  cpu: z.number().min(SERVICE_LIMITS.minCpu).max(SERVICE_LIMITS.maxCpu),
  memory: MemorySchema,
  storage: StorageSchema.default('10Gi'),
  gpu: GpuSchema.optional(),
  expose: z.array(ExposeSchema).default([]),
  env: z.record(z.string(), z.string()).default({}),
  command: z.array(z.string()).optional(),
  placement: z.string().regex(SLUG_PATTERN, 'Placement group must be a lowercase slug').default('default'),
  today: z.object({ aws: z.string().min(2) }).strict().optional(),
  usage: UsageSchema.optional(),
  max_monthly_price: z.number().positive().optional(),
}).strict(); // strict: a typo'd optional key would otherwise be dropped silently

export const LemnisManifestSchema = z.object({
  version: z.enum(['1', '1.0'], { error: 'use "1"' }).default('1'),
  project: z.string().min(MIN_PROJECT_LENGTH).regex(SLUG_PATTERN, 'Project name must be 2-63 lowercase alphanumeric chars or hyphens'),
  region: z.string().min(2).max(32).optional(),
  services: z.record(
    z.string().regex(SLUG_PATTERN, 'Service name must be a lowercase slug'),
    ServiceSchema,
  ).refine((svcs) => Object.keys(svcs).length > 0, {
    message: 'At least one service must be declared under services:',
  }),
}).strict().superRefine((manifest, ctx) => {
  // Akash only routes private traffic between services in the same placement
  // group (one provider), so a cross-group or unknown target would deploy broken.
  for (const [serviceName, svc] of Object.entries(manifest.services)) {
    checkTodayAws(serviceName, svc, ctx);
    svc.expose.forEach((port, portIndex) => {
      for (const target of port.to ?? []) {
        const path = ['services', serviceName, 'expose', portIndex, 'to'];
        if (target === serviceName) {
          ctx.addIssue({ code: 'custom', path, message: 'a service cannot list itself; name the services that need this port' });
          continue;
        }
        const targetSvc = Object.hasOwn(manifest.services, target) ? manifest.services[target] : undefined;
        if (!targetSvc) {
          ctx.addIssue({ code: 'custom', path, message: `"${target}" is not a service in this manifest` });
        } else if (targetSvc.placement !== svc.placement) {
          ctx.addIssue({
            code: 'custom',
            path,
            message: `"${target}" is in placement group "${targetSvc.placement}", not "${svc.placement}"; services in different groups can only talk over public URLs`,
          });
        }
      }
    });
  }
});

// Checked at parse time so `validate` agrees with `estimate`: a guessed baseline
// would misstate what the customer pays AWS today.
function checkTodayAws(
  serviceName: string,
  svc: { today?: { aws: string }; gpu?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (!svc.today) return;
  const path = ['services', serviceName, 'today', 'aws'];
  if (svc.gpu) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'today.aws is not supported on GPU services; their baseline is the AWS on-demand per-GPU price. Remove today.aws',
    });
    return;
  }
  if (svc.today.aws.toLowerCase().trim() !== FARGATE && !findAwsInstance(svc.today.aws)) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: `${unknownInstanceMessage(svc.today.aws)}. Remove today.aws to compare against the cheapest instance that fits`,
    });
  }
}

export type ServiceManifest = z.infer<typeof ServiceSchema>;
export type LemnisManifest = z.infer<typeof LemnisManifestSchema>;

export interface ManifestParseResult {
  manifest: LemnisManifest;
  warnings: string[];
}

/**
 * Parse and validate a lemnis.yaml string, returning both the typed manifest
 * and security/confidentiality warnings (e.g. secret-looking env keys).
 */
export function parseLemnisYaml(yamlContent: string): ManifestParseResult {
  let raw: unknown;
  try {
    raw = withoutExtensions(yaml.load(yamlContent, { schema: YAML_SCHEMA }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`YAML syntax error: ${msg}`);
  }

  if (raw == null) {
    throw new Error('Invalid lemnis.yaml: the file is empty. It needs a project name and at least one service');
  }

  const parsed = LemnisManifestSchema.safeParse(raw, { error: explainMistake });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid lemnis.yaml: ${details}`);
  }

  const warnings = collectManifestWarnings(parsed.data);
  return { manifest: parsed.data, warnings };
}

const YAML_KINDS: Record<string, string> = {
  int: 'a whole number',
  number: 'a number, without quotes',
  array: 'a list',
  object: 'a group of settings',
  record: 'a group of settings',
};

/** Zod's own words ("expected record, received undefined") do not help someone who writes YAML. */
function explainMistake(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code === 'invalid_type') {
    if (issue.input == null) return 'is missing';
    if (issue.expected === 'string') return `should be text. Put it in quotes: "${String(issue.input)}"`;
    return `should be ${YAML_KINDS[issue.expected] ?? issue.expected}`;
  }
  if (issue.code === 'too_small') {
    if (issue.origin === 'string') return `needs at least ${issue.minimum} characters`;
    return issue.inclusive ? `must be at least ${issue.minimum}` : `must be more than ${issue.minimum}`;
  }
  if (issue.code === 'too_big') {
    return issue.origin === 'string' ? `can have at most ${issue.maximum} characters` : `must be at most ${issue.maximum}`;
  }
  return undefined;
}

/** Drop top-level `x-…` sections, which Compose files use to hold shared YAML anchors. */
function withoutExtensions(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !key.startsWith('x-')));
}

function collectManifestWarnings(manifest: LemnisManifest): string[] {
  const warnings: string[] = [];
  for (const [serviceName, svc] of Object.entries(manifest.services)) {
    if (svc.image.endsWith(':latest') || !svc.image.includes(':')) {
      warnings.push(`Service "${serviceName}" uses an unpinned image tag ("${svc.image}"). Pin an explicit version tag or digest.`);
    }
    if (svc.today && findAwsInstance(svc.today.aws)?.arm) {
      warnings.push(
        `Service "${serviceName}" runs on ${svc.today.aws} today, which is ARM. Akash providers run x86, so publish a linux/amd64 image first.`,
      );
    }
    for (const envKey of Object.keys(svc.env)) {
      if (SUSPICIOUS_SECRET_KEY.test(envKey)) {
        warnings.push(
          `Service "${serviceName}" defines env "${envKey}". Never place plaintext secrets in lemnis.yaml — Akash providers can inspect container env vars.`,
        );
      }
    }
    if (svc.usage?.from_aws && !manifest.region) {
      warnings.push(
        `Service "${serviceName}" declares usage.from_aws without a pinned region. Set "region: us-east" to keep latency low near AWS.`,
      );
    }
  }
  return warnings;
}

/** Fargate has no instance size to copy. */
const STARTER_FARGATE_SIZE = { vcpu: 2, memoryGiB: 8 };

export interface StarterOptions {
  /** The AWS instance type the customer runs today, or "fargate". */
  awsInstance?: string;
  storageGiB?: number;
  /** Monthly traffic to the internet. */
  egressGiB?: number;
  /** Monthly data the service would still read from AWS. */
  fromAwsGiB?: number;
}

/** A commented lemnis.yaml sized like the AWS instance the customer runs today. */
export function createStarterManifestYaml(
  projectName: string,
  { awsInstance = 'm7i.large', storageGiB = 20, egressGiB = 500, fromAwsGiB = 50 }: StarterOptions = {},
): string {
  const today = awsInstance.toLowerCase().trim();
  const size = today === FARGATE ? STARTER_FARGATE_SIZE : findAwsInstance(today);
  if (!size) throw new Error(unknownInstanceMessage(awsInstance));
  const memory = Number.isInteger(size.memoryGiB) ? `${size.memoryGiB}Gi` : `${size.memoryGiB * 1024}Mi`;
  return `version: "1"
project: ${starterProjectName(projectName)}
region: us-east
services:
  api:
${withComment('    image: nginx:1.27', 'your container image')}
    cpu: ${size.vcpu}
    memory: ${memory}
    storage: ${storageGiB}Gi
    expose:
${withComment('      - port: 80', 'the port your container listens on')}
${withComment('        as: 80', 'publish it on the internet')}
${withComment('    env:', 'never put passwords or keys here')}
      LOG_LEVEL: info
    today:
${withComment(`      aws: ${today}`, 'what it runs on now, or "fargate"; remove if unsure')}
    usage:
${withComment(`      egress: ${egressGiB}Gi`, 'monthly traffic to the internet')}
${withComment(`      from_aws: ${fromAwsGiB}Gi`, 'monthly data it still reads from AWS (RDS, S3)')}
`;
}

function starterProjectName(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '');
  // dump() adds the quotes a name like 2026 or true needs to stay text.
  return yaml.dump(slug.length >= MIN_PROJECT_LENGTH ? slug : 'my-lemnis-app').trim();
}

function withComment(line: string, comment: string): string {
  const COMMENT_COLUMN = 31;
  return `${line.padEnd(COMMENT_COLUMN)}# ${comment}`;
}
