import yaml from 'js-yaml';
import { z } from 'zod';
import { GPU_MODELS } from '../pricing/catalog.js';
import { CLOUDS, CLOUD_IDS, type CloudId, DEFAULT_CLOUD } from '../pricing/clouds.js';
import { findServer, isKnownServer, unknownServerMessage } from '../pricing/servers.js';
import { orList } from '../words.js';

const SIZE_PATTERN = /^(\d+(?:\.\d+)?)(Mi|Gi|Ti)$/i;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const MAX_SLUG_LENGTH = 63;
export const MIN_PROJECT_LENGTH = 2;
export const MIB_PER_GIB = 1024;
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
  if (unit === 'gi') return Math.round(value * MIB_PER_GIB);
  return Math.round(value * MIB_PER_GIB * MIB_PER_GIB);
}

export function toGiB(size: string): number {
  return parseSizeToMiB(size) / MIB_PER_GIB;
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

const TODAY_HINT =
  `name one cloud: ${orList(CLOUD_IDS)}. ` +
  `For example "today: azure", or "today: { azure: ${CLOUDS.azure.typicalServer} }"`;

const TodaySchema = z.union(
  [
    z.enum(CLOUD_IDS),
    z
      .partialRecord(z.enum(CLOUD_IDS), z.string().min(1))
      // abort: the checks across services below need a cloud to look at.
      .refine((today) => Object.keys(today).length === 1, { abort: true }),
  ],
  { error: TODAY_HINT },
);

const UsageSchema = z.object({
  egress: SizeSchema.optional(),
  from_aws: SizeSchema.optional(),
  from_azure: SizeSchema.optional(),
  from_google: SizeSchema.optional(),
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
  today: TodaySchema.optional(),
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
    checkToday(serviceName, svc, ctx);
    checkReadBack(serviceName, svc, ctx);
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

export type ServiceManifest = z.infer<typeof ServiceSchema>;
type Origin = Pick<ServiceManifest, 'today' | 'usage'>;

/** Where a service runs today. A file that does not say is compared with AWS. */
export function runsOn({ today }: Origin): { cloud: CloudId; server?: string } {
  if (typeof today !== 'object') return { cloud: today ?? DEFAULT_CLOUD };
  const [[cloud, server]] = Object.entries(today) as [CloudId, string][];
  return { cloud, server };
}

/** What the service would still read from its cloud each month after moving. */
export function readBackGiB(svc: Origin): number {
  return toGiB(svc.usage?.[`from_${runsOn(svc).cloud}`] ?? '0Gi');
}

// Checked at parse time so `validate` agrees with `estimate`: a guessed server
// would misstate what the customer pays today.
function checkToday(serviceName: string, svc: ServiceManifest, ctx: z.RefinementCtx): void {
  const { cloud, server } = runsOn(svc);
  if (server === undefined) return;
  const report = (message: string): void =>
    ctx.addIssue({ code: 'custom', path: ['services', serviceName, 'today', cloud], message });
  if (svc.gpu) {
    report(`GPU services are compared by GPU, not by server. Write "today: ${cloud}"`);
  } else if (!isKnownServer(cloud, server)) {
    report(`${unknownServerMessage(cloud, server)}. Write "today: ${cloud}" to compare with the cheapest server that fits`);
  }
}

/** Data read from a cloud the service does not run on would be missing from both sides of the comparison. */
function checkReadBack(serviceName: string, svc: ServiceManifest, ctx: z.RefinementCtx): void {
  const { cloud } = runsOn(svc);
  for (const other of CLOUD_IDS) {
    if (other === cloud || svc.usage?.[`from_${other}`] === undefined) continue;
    const wayOut = svc.today === undefined ? ` or add "today: ${other}"` : '';
    ctx.addIssue({
      code: 'custom',
      path: ['services', serviceName, 'usage', `from_${other}`],
      message: `this service is compared with ${CLOUDS[cloud].name}, so use from_${cloud}${wayOut}`,
    });
  }
}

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
    const { cloud, server } = runsOn(svc);
    if (server && findServer(cloud, server)?.arm) {
      warnings.push(
        `Service "${serviceName}" runs on ${server} today, which is ARM. Akash providers run x86, so publish a linux/amd64 image first.`,
      );
    }
    for (const envKey of Object.keys(svc.env)) {
      if (SUSPICIOUS_SECRET_KEY.test(envKey)) {
        warnings.push(
          `Service "${serviceName}" defines env "${envKey}". Never place plaintext secrets in lemnis.yaml — Akash providers can inspect container env vars.`,
        );
      }
    }
    if (readBackGiB(svc) > 0 && !manifest.region) {
      warnings.push(
        `Service "${serviceName}" reads data from ${CLOUDS[cloud].name}, but the file has no region. Set "region" to one near it, for example "region: us-east".`,
      );
    }
  }
  return warnings;
}
