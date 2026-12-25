import { beforeEach, describe, expect, it } from 'vitest';
import type { TestCanister } from './ic-host';
import { ANONYMOUS_REJECTED, admin, alice, anonymous, compiledWasm, deploy, mallory, ok, refused } from './helpers';

interface Row {
  id: string;
  data: [string, string][];
}
interface Table {
  name: string;
  recordCount: bigint;
}

let database: TestCanister;
beforeEach(() => {
  database = deploy('database');
  ok(database, 'createTable', ['app'], alice);
  ok(database, 'insert', ['app', [['flag', 'on'], ['env', 'prod']]], alice);
});

const rows = (table: string): string[] => ok<Row[]>(database, 'list', [table], alice).map((row) => row.id);

describe('isolation between customers', () => {
  it("strangers cannot read, change or delete someone else's records", () => {
    expect(refused(database, 'get', ['app', 'rec-0'], mallory)).toBe('Not authorized');
    expect(refused(database, 'list', ['app'], mallory)).toBe('Not authorized');
    expect(refused(database, 'queryByField', ['app', 'flag', 'on'], mallory)).toBe('Not authorized');
    expect(refused(database, 'update', ['app', 'rec-0', [['flag', 'hacked']]], mallory)).toBe('Not authorized');
    expect(refused(database, 'delete', ['app', 'rec-0'], mallory)).toBe('Not authorized');
    expect(refused(database, 'deleteTable', ['app'], mallory)).toBe('Not authorized');
  });

  it('an admin can read a table for support but never change it', () => {
    expect(ok<Row>(database, 'get', ['app', 'rec-0'], admin).data[0]).toEqual(['flag', 'on']);
    expect(refused(database, 'update', ['app', 'rec-0', []], admin)).toBe('Not authorized');
  });

  it('tables with similar names stay separate', () => {
    ok(database, 'createTable', ['app-prod'], alice);
    ok(database, 'insert', ['app-prod', [['flag', 'off']]], alice);
    ok(database, 'insert', ['app-prod', [['flag', 'off']]], alice);
    expect(rows('app')).toEqual(['rec-0']);
    expect(rows('app-prod')).toEqual(['rec-0', 'rec-1']);
  });
});

it('returns a record once even when several fields match', () => {
  ok(database, 'insert', ['app', [['tag', 'x'], ['tag', 'x']]], alice);
  expect(ok<Row[]>(database, 'queryByField', ['app', 'tag', 'x'], alice)).toHaveLength(1);
});

it('keeps the record count exact and never reuses an id', () => {
  ok(database, 'delete', ['app', 'rec-0'], alice);
  expect(database.call<Table[]>('listTables', [], { caller: alice })[0].recordCount).toBe(0n);
  expect(ok<Row>(database, 'insert', ['app', []], alice).id).toBe('rec-1');
});

it('refuses oversized records', () => {
  const manyFields = Array.from({ length: 65 }, (_, i) => [`k${i}`, 'v']);
  expect(refused(database, 'insert', ['app', manyFields], alice)).toMatch(/64 fields/);
  expect(refused(database, 'insert', ['app', [['k', 'v'.repeat(4_097)]]], alice)).toMatch(/4096/);
});

it('rejects the anonymous principal', () => {
  expect(refused(database, 'createTable', ['ghost'], anonymous)).toBe(ANONYMOUS_REJECTED);
  expect(refused(database, 'list', ['app'], anonymous)).toBe(ANONYMOUS_REJECTED);
});

it('keeps tables and record numbering across an upgrade', () => {
  database.upgrade(compiledWasm('database'));
  expect(rows('app')).toEqual(['rec-0']);
  expect(ok<Row>(database, 'insert', ['app', []], alice).id).toBe('rec-1');
});
