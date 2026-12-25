import { beforeEach, describe, expect, it } from 'vitest';
import type { TestCanister } from './ic-host';
import { ANONYMOUS_REJECTED, admin, alice, anonymous, compiledWasm, deploy, mallory, ok, refused } from './helpers';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

interface StoredObject {
  data: Uint8Array | number[];
}
interface Bucket {
  id: string;
  objectCount: bigint;
  totalSize: bigint;
}

let storage: TestCanister;
beforeEach(() => {
  storage = deploy('storage');
  ok(storage, 'createBucket', ['app-config'], alice);
  ok(storage, 'uploadObject', ['app-config', 'env.json', bytes('{"a":1}'), 'application/json'], alice);
});

const bucket = (): Bucket => storage.call<Bucket[]>('listBuckets', [], { caller: alice })[0];

describe('isolation between customers', () => {
  it('objects are private until the owner makes the bucket public', () => {
    expect(refused(storage, 'getObject', ['app-config', 'env.json'], mallory)).toBe('Not authorized');
    expect(refused(storage, 'listObjects', ['app-config'], anonymous)).toBe('Not authorized');
    expect(refused(storage, 'setBucketVisibility', ['app-config', true], mallory)).toBe('Not authorized');
    ok(storage, 'setBucketVisibility', ['app-config', true], alice);
    const object = ok<StoredObject>(storage, 'getObject', ['app-config', 'env.json'], anonymous);
    expect(new TextDecoder().decode(Uint8Array.from(object.data))).toBe('{"a":1}');
  });

  it("strangers cannot write to or delete from someone else's bucket", () => {
    expect(refused(storage, 'uploadObject', ['app-config', 'env.json', bytes('x'), 'text/plain'], mallory)).toBe('Not authorized');
    expect(refused(storage, 'deleteObject', ['app-config', 'env.json'], mallory)).toBe('Not authorized');
    expect(refused(storage, 'deleteBucket', ['app-config'], mallory)).toBe('Not authorized');
  });

  it("a crafted bucket name or key cannot reach another bucket", () => {
    expect(refused(storage, 'createBucket', ['app-config/env.json'], mallory)).toMatch(/Bucket name/);
    ok(storage, 'createBucket', ['app'], mallory);
    expect(refused(storage, 'getObject', ['app', '-config/env.json'], mallory)).toBe('Object not found');
    expect(refused(storage, 'uploadObject', ['app', '../app-config/env.json', bytes('x'), 'text/plain'], mallory)).toMatch(/Object key/);
  });
});

it('keeps object counts and sizes exact through overwrite and delete', () => {
  expect(bucket()).toMatchObject({ objectCount: 1n, totalSize: 7n });
  ok(storage, 'uploadObject', ['app-config', 'env.json', bytes('{}'), 'application/json'], alice);
  expect(bucket()).toMatchObject({ objectCount: 1n, totalSize: 2n });
  expect(refused(storage, 'deleteBucket', ['app-config'], alice)).toMatch(/not empty/);
  ok(storage, 'deleteObject', ['app-config', 'env.json'], alice);
  expect(bucket()).toMatchObject({ objectCount: 0n, totalSize: 0n });
  ok(storage, 'deleteBucket', ['app-config'], alice);
});

it('refuses objects over 2 MiB', () => {
  const tooBig = new Uint8Array(2_097_153);
  expect(refused(storage, 'uploadObject', ['app-config', 'big.bin', tooBig, 'application/octet-stream'], alice)).toMatch(/2 MiB/);
});

it('rejects anonymous writes and shows platform totals to admins only', () => {
  expect(refused(storage, 'createBucket', ['ghost-bucket'], anonymous)).toBe(ANONYMOUS_REJECTED);
  expect(refused(storage, 'getStats', [], mallory)).toMatch(/controller/);
  expect(ok(storage, 'getStats', [], admin)).toEqual({ buckets: 1n, objects: 1n, totalBytes: 7n });
});

it('keeps objects across an upgrade', () => {
  storage.upgrade(compiledWasm('storage'));
  expect(ok(storage, 'listObjects', ['app-config'], alice)).toEqual(['env.json']);
});
