import yaml from 'js-yaml';
import { estimateProjectSavings } from '../estimator/estimator.js';
import { DEFAULT_MARKUP_PERCENT, GPU_CATALOG, HOURS_PER_MONTH, MICRO_USD_PER_USD } from '../pricing/catalog.js';
import { cloudNames, listPriceName } from '../pricing/clouds.js';
import { type LemnisManifest, type ServiceManifest, parseSizeToMiB } from '../schema/manifest.js';

// Akash blocks average ~6 seconds -> ~600 blocks/hour -> ~438,000 blocks/month.
const AKASH_BLOCKS_PER_HOUR = 600;

interface SdlExposeEntry {
  port: number;
  as?: number;
  to: Array<{ global?: boolean; service?: string }>;
}

/**
 * Deterministically generate an Akash SDL v2.0 deployment manifest from a validated
 * lemnis.yaml specification, enforcing per-service 50% savings bid caps.
 */
export function generateAkashSdl(
  manifest: LemnisManifest,
  markupPercent: number = DEFAULT_MARKUP_PERCENT,
): string {
  const estimate = estimateProjectSavings(manifest, markupPercent);
  const markupFactor = 1 + markupPercent / 100;

  const services: Record<string, unknown> = {};
  const computeProfiles: Record<string, unknown> = {};
  const placementGroups = new Map<string, Record<string, { denom: string; amount: number }>>();
  const deployment: Record<string, Record<string, { profile: string; count: number }>> = {};

  const lines = [...estimate.services].sort((a, b) => (a.service < b.service ? -1 : 1));
  for (const { service: name, bidCapHourlyUsd } of lines) {
    const svc = manifest.services[name];
    services[name] = buildSdlService(svc);
    computeProfiles[name] = buildComputeProfile(svc);

    const providerHourlyCapUsd = bidCapHourlyUsd / markupFactor;
    const uactPerBlock = Math.max(1, Math.floor((providerHourlyCapUsd * MICRO_USD_PER_USD) / AKASH_BLOCKS_PER_HOUR));

    const group = svc.placement;
    const pricingMap = placementGroups.get(group) ?? {};
    pricingMap[name] = { denom: 'uact', amount: uactPerBlock };
    placementGroups.set(group, pricingMap);

    deployment[name] = {
      [group]: { profile: name, count: 1 },
    };
  }

  const placement: Record<string, unknown> = {};
  for (const groupName of Array.from(placementGroups.keys()).sort()) {
    const attributes: Record<string, string> = {};
    if (manifest.region) {
      attributes.region = manifest.region;
    }
    placement[groupName] = {
      ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      signedBy: { anyOf: ['akash1365yvmc4s7awdyj3n2sav7xfx76adc6dnmlx63'] },
      pricing: placementGroups.get(groupName),
    };
  }

  const sdlDoc = {
    version: '2.0',
    services,
    profiles: {
      compute: computeProfiles,
      placement,
    },
    deployment,
  };

  const clouds = estimate.clouds.map(({ cloud }) => cloud);
  const header = [
    `# Generated deterministically by @lemnis/sdk for project "${manifest.project}"`,
    `# Price limits: half of the ${cloudNames(clouds)} price (${listPriceName(clouds)}), or your max_monthly_price. A month is ${HOURS_PER_MONTH} hours.`,
  ].join('\n');

  return `${header}\n${yaml.dump(sdlDoc, { noRefs: true, lineWidth: 100, sortKeys: false })}`;
}

function buildSdlService(svc: ServiceManifest): Record<string, unknown> {
  const expose: SdlExposeEntry[] = svc.expose.map((rule) => ({
    port: rule.port,
    ...(rule.as !== undefined ? { as: rule.as } : {}),
    // Naming services keeps a port private, whatever "as" says.
    to: rule.to?.length ? rule.to.map((peer) => ({ service: peer })) : [{ global: true }],
  }));

  const envList = Object.entries(svc.env)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);

  return {
    image: svc.image,
    ...(svc.command ? { command: svc.command } : {}),
    ...(envList.length > 0 ? { env: envList } : {}),
    ...(expose.length > 0 ? { expose } : {}),
  };
}

function buildComputeProfile(svc: ServiceManifest): Record<string, unknown> {
  const memoryMiB = parseSizeToMiB(svc.memory);
  const storageMiB = parseSizeToMiB(svc.storage);

  const resources: Record<string, unknown> = {
    cpu: { units: svc.cpu },
    memory: { size: `${memoryMiB}Mi` },
    storage: [{ size: `${storageMiB}Mi` }],
  };

  if (svc.gpu) {
    const { sdlMemory } = GPU_CATALOG[svc.gpu.model];
    resources.gpu = {
      units: svc.gpu.count,
      attributes: {
        vendor: {
          nvidia: [{ model: svc.gpu.model, ...(sdlMemory ? { ram: sdlMemory } : {}) }],
        },
      },
    };
  }

  return { resources };
}
