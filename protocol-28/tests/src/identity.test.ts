import type { Principal } from '@icp-sdk/core/principal';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TestCanister } from './ic-host';
import { ANONYMOUS_REJECTED, admin, alice, anonymous, bridge, compiledWasm, deploy, mallory, ok, refused } from './helpers';

const OWNER = { owner: null };
const DEVELOPER = { developer: null };
const VIEWER = { viewer: null };
const CODE = 'q7Zk2mXv9LpR4tWy8NbC1s';
const TEN_MINUTES = 600;

let identity: TestCanister;
let org: string;
beforeEach(() => {
  identity = deploy('identity');
  org = ok<{ id: string }>(identity, 'createOrganization', ['Acme'], alice).id;
});

const roleOf = (who: Principal): unknown => identity.call<unknown[]>('roleOf', [org, who], { caller: bridge })[0];

describe('organization roles', () => {
  it('only owners can change who is in an organization', () => {
    ok(identity, 'setMemberRole', [org, bridge, DEVELOPER], alice);
    expect(refused(identity, 'setMemberRole', [org, mallory, OWNER], mallory)).toBe('Not authorized');
    expect(refused(identity, 'setMemberRole', [org, bridge, OWNER], bridge)).toBe('Not authorized');
    expect(refused(identity, 'removeMember', [org, alice], bridge)).toBe('Not authorized');
  });

  it("an invited co-owner cannot take the organization from its founder", () => {
    ok(identity, 'setMemberRole', [org, mallory, OWNER], alice);
    expect(refused(identity, 'setMemberRole', [org, alice, VIEWER], mallory)).toMatch(/founding owner/);
    expect(refused(identity, 'removeMember', [org, alice], mallory)).toMatch(/root organization owner/);
    expect(roleOf(alice)).toEqual(OWNER);
  });

  it('the founder can step down once another owner exists, but not before', () => {
    expect(refused(identity, 'setMemberRole', [org, alice, VIEWER], alice)).toMatch(/last organization owner/);
    ok(identity, 'setMemberRole', [org, bridge, OWNER], alice);
    ok(identity, 'setMemberRole', [org, alice, VIEWER], alice);
    expect(roleOf(alice)).toEqual(VIEWER);
  });

  it('strangers cannot read an organization', () => {
    expect(refused(identity, 'getOrganization', [org], mallory)).toBe('Not authorized');
    expect(identity.call('listMyOrganizations', [], { caller: mallory })).toEqual([]);
  });
});

describe('link codes', () => {
  it('add one person with the chosen role, once', () => {
    ok(identity, 'createLinkCode', [org, DEVELOPER, CODE], alice);
    ok(identity, 'redeemLinkCode', [CODE], bridge);
    expect(roleOf(bridge)).toEqual(DEVELOPER);
    expect(refused(identity, 'redeemLinkCode', [CODE], mallory)).toMatch(/Invalid or expired/);
  });

  it('stop working after ten minutes', () => {
    ok(identity, 'createLinkCode', [org, DEVELOPER, CODE], alice);
    identity.advanceSeconds(TEN_MINUTES + 1);
    expect(refused(identity, 'redeemLinkCode', [CODE], bridge)).toMatch(/Invalid or expired/);
    expect(roleOf(bridge)).toBeUndefined();
  });

  it('can only be created by an owner, and must be long enough to be unguessable', () => {
    expect(refused(identity, 'createLinkCode', [org, OWNER, CODE], mallory)).toBe('Not authorized');
    expect(refused(identity, 'createLinkCode', [org, OWNER, 'short'], alice)).toMatch(/16-128/);
  });

  it('stop working once their creator is no longer an owner', () => {
    ok(identity, 'setMemberRole', [org, bridge, OWNER], alice);
    ok(identity, 'createLinkCode', [org, OWNER, CODE], bridge);
    ok(identity, 'removeMember', [org, bridge], alice);
    expect(refused(identity, 'redeemLinkCode', [CODE], bridge)).toMatch(/Invalid or expired/);
    expect(roleOf(bridge)).toBeUndefined();
  });

  it('are limited per organization, and expired ones stop counting', () => {
    for (let i = 0; i < 20; i += 1) ok(identity, 'createLinkCode', [org, VIEWER, `${CODE}-${i}`], alice);
    expect(refused(identity, 'createLinkCode', [org, VIEWER, `${CODE}-more`], alice)).toMatch(/active link codes/);
    identity.advanceSeconds(TEN_MINUTES + 1);
    ok(identity, 'createLinkCode', [org, VIEWER, `${CODE}-0`], alice);
  });
});

it('rejects the anonymous principal everywhere', () => {
  expect(refused(identity, 'register', [], anonymous)).toBe(ANONYMOUS_REJECTED);
  expect(refused(identity, 'createOrganization', ['Ghost'], anonymous)).toBe(ANONYMOUS_REJECTED);
  expect(refused(identity, 'setMemberRole', [org, anonymous, VIEWER], alice)).toBe(ANONYMOUS_REJECTED);
  expect(refused(identity, 'redeemLinkCode', [CODE], anonymous)).toBe(ANONYMOUS_REJECTED);
});

it('shows the user count to admins only', () => {
  ok(identity, 'register', [], alice);
  expect(refused(identity, 'getUserCount', [], mallory)).toMatch(/controller/);
  expect(ok(identity, 'getUserCount', [], admin)).toBe(1n);
});

it('keeps organizations and pending link codes across an upgrade', () => {
  ok(identity, 'createLinkCode', [org, DEVELOPER, CODE], alice);
  identity.upgrade(compiledWasm('identity'));
  ok(identity, 'redeemLinkCode', [CODE], bridge);
  expect(roleOf(bridge)).toEqual(DEVELOPER);
  expect(ok<{ id: string }>(identity, 'createOrganization', ['Second'], alice).id).toBe('org-1');
});
