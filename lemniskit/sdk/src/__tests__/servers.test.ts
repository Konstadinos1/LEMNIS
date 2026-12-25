import { describe, expect, it } from 'vitest';
import {
  CLOUDS,
  CLOUD_IDS,
  type CloudId,
  cheapestFit,
  closestServers,
  cloudOf,
  completionsOf,
  findServer,
  isGpuServer,
  isKnownServer,
  unknownServerMessage,
} from '../index.js';

describe.each(CLOUD_IDS)('the servers of %s', (cloud) => {
  it('are found by name, in any letter case', () => {
    for (const { id } of CLOUDS[cloud].servers) {
      expect(findServer(cloud, `  ${id.toUpperCase()} `)?.id).toBe(id);
      expect(findServer(cloud, id.toLowerCase())?.id).toBe(id);
    }
  });

  it.each([[0.5, 1], [1, 2], [2, 16], [8, 64], [48, 96], [64, 512]])(
    'include one that runs %s vCPU and %s GiB steadily on x86',
    (vcpu, memoryGiB) => {
      const server = cheapestFit(cloud, vcpu, memoryGiB);
      expect(server).toMatchObject({ burstable: false, arm: false });
      expect(server.vcpu).toBeGreaterThanOrEqual(vcpu);
      expect(server.memoryGiB).toBeGreaterThanOrEqual(memoryGiB);
    },
  );

  it.each(['', '   ', '.', 'zz9.large', 'nonsense'])('are not guessed from %j', (typed) => {
    expect(closestServers(cloud, typed)).toEqual([]);
  });

  it('start with a typical one of 2 vCPU and 8 GiB', () => {
    expect(findServer(cloud, CLOUDS[cloud].typicalServer)).toMatchObject({ vcpu: 2, memoryGiB: 8 });
  });
});

describe('the cheapest server that fits a small web API', () => {
  it.each([
    ['aws', 'm5a.large'],
    ['azure', 'D2as_v5'],
    ['google', 'e2-standard-2'],
  ] as const)('is, at %s, %s', (cloud, server) => {
    expect(cheapestFit(cloud, 2, 8).id).toBe(server);
  });
});

describe('names as people copy them', () => {
  it.each(['Standard_D2as_v5', 'standard d2as v5', 'D2as v5', 'Standard D2as v5 (2 vcpus, 8 GiB memory)'])(
    '%j is the Azure server D2as_v5',
    (name) => {
      expect(findServer('azure', name)?.id).toBe('D2as_v5');
    },
  );

  it('are never called wrong while they are still being typed', () => {
    const typedInFull: [CloudId, string][] = [
      ['aws', 'm7i.large'],
      ['aws', 'fargate'],
      ['azure', 'Standard_D2as_v5'],
      ['azure', 'Standard D2as v5'],
      ['google', 'e2-standard-2'],
    ];
    for (const [cloud, name] of typedInFull) {
      for (let length = 0; length <= name.length; length += 1) {
        expect(completionsOf(cloud, name.slice(0, length)), name.slice(0, length)).not.toEqual([]);
      }
      expect(isKnownServer(cloud, name), name).toBe(true);
    }
  });
});

describe('a server LEMNIS has no price for', () => {
  it.each([
    ['aws', 'm5d.large', 'm5.large'],
    ['aws', 'C5N.xlarge', 'c5.xlarge'],
    ['aws', ' t3.medim ', 't3.medium'],
    ['aws', 'm5', 'm5.large'],
    ['azure', 'D2ds_v5', 'D2s_v5'],
    ['azure', 'Standard_DC2as_v5', 'D2as_v5'],
    ['azure', 'D2 v3/D2s v3', 'D2_v3'],
    ['google', 'e2-standard-3', 'e2-standard-2'],
    ['google', 'c3-standard-4-lssd', 'c3-standard-4'],
  ] as const)('at %s: for %j we suggest %s first', (cloud, typed, first) => {
    const close = closestServers(cloud, typed);
    expect(close[0]).toBe(first);
    expect(close.length).toBeLessThanOrEqual(4);
    for (const id of close) expect(findServer(cloud, id), id).toBeDefined();
  });

  it.each([
    ['aws', 'i3.large'],
    ['azure', 'L8s_v3'],
    ['google', 'a2-highgpu-1g'],
  ] as const)('at %s: %s is another kind of machine, so we suggest none', (cloud, typed) => {
    expect(closestServers(cloud, typed)).toEqual([]);
  });

  it('is explained with a suggestion and what LEMNIS does know', () => {
    expect(unknownServerMessage('aws', 'm5d.large')).toBe(
      'unknown AWS server "m5d.large". Did you mean m5.large or m5a.large? LEMNIS knows most servers in the C, M, R and T families up to 64 vCPU, and fargate',
    );
    expect(unknownServerMessage('google', 'x9')).toBe(
      'unknown Google Cloud server "x9". LEMNIS knows most servers in the C, E, N and T series up to 64 vCPU',
    );
  });

  it('is recognised when it belongs to another cloud', () => {
    expect(unknownServerMessage('azure', 'm7i.large')).toBe('"m7i.large" is an AWS server, not an Azure server');
    expect(unknownServerMessage('aws', 'E2-Standard-2')).toBe('"E2-Standard-2" is a Google Cloud server, not an AWS server');
    expect(unknownServerMessage('google', 'fargate')).toBe('"fargate" is an AWS service, not a Google Cloud server');
  });

  it.each([
    ['aws', 'p5.48xlarge', 'an AWS'],
    ['azure', 'Standard_NC40ads_H100_v5', 'an Azure'],
    ['google', 'a2-ultragpu-1g', 'a Google Cloud'],
  ] as const)('is explained when it is a GPU server at %s: %s', (cloud, name, owner) => {
    expect(unknownServerMessage(cloud, name)).toBe(
      `"${name}" is ${owner} GPU server, and those are compared by GPU: add "gpu: { model: h100, count: 1 }" to the service`,
    );
  });

  it('is only called a GPU server when it is one', () => {
    for (const cloud of CLOUD_IDS) {
      for (const { server } of Object.values(CLOUDS[cloud].gpus)) expect(isGpuServer(cloud, server), server).toBe(true);
      for (const { id } of CLOUDS[cloud].servers) expect(isGpuServer(cloud, id), id).toBe(false);
    }
  });
});

describe('traffic prices', () => {
  it.each([
    ['aws', 100, 0.09, 0.09],
    ['azure', 100, 0.08, 0.087],
    ['google', 200, 0.085, 0.12],
  ] as const)('at %s: the first %s GiB are free, then $%s; data read back costs $%s', (cloud, freeGiB, perGiB, readBack) => {
    const { internetTiers, readBackTiers } = CLOUDS[cloud];
    expect(internetTiers[0]).toEqual({ upToGiB: freeGiB, perGiB: 0 });
    expect(internetTiers[1].perGiB).toBe(perGiB);
    expect(readBackTiers[0].perGiB).toBe(readBack);
  });

  it('get cheaper with every step, and the last step has no end', () => {
    for (const cloud of CLOUD_IDS) {
      for (const tiers of [CLOUDS[cloud].internetTiers.slice(1), CLOUDS[cloud].readBackTiers]) {
        expect(tiers.at(-1)?.upToGiB).toBeNull();
        expect(tiers.map((tier) => tier.perGiB)).toEqual(tiers.map((tier) => tier.perGiB).sort((a, b) => b - a));
      }
    }
  });
});

describe('cloudOf', () => {
  it.each([
    ['m7i.large', 'aws'],
    ['fargate', 'aws'],
    ['Standard D2as v5', 'azure'],
    ['E2-STANDARD-2', 'google'],
    ['i3.large', undefined],
    ['', undefined],
  ])('%s belongs to %s', (name, cloud) => {
    expect(cloudOf(name)).toBe(cloud);
  });
});
