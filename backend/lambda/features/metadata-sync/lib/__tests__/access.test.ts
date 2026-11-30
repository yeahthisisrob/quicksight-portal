import { describe, expect, it } from 'vitest';

import { databaseAccess, databasesOf, grantFixes } from '../access';

const ROLE = 'arn:aws:iam::111122223333:role/Portal';
const [orders] = databasesOf([
  { database: 'sales', table: 'orders', project: 'Sales' },
  { database: 'sales', table: 'returns', project: 'Sales' },
]);
if (!orders) throw new Error('fixture');

describe('databaseAccess', () => {
  it('reads and writes when every table is visible and ALTER is granted on all of them', () => {
    const access = databaseAccess(orders, {
      visible: ['orders', 'returns', 'other'],
      grants: [{ on: 'all-tables', permissions: ['DESCRIBE', 'ALTER'] }],
    });
    expect(access).toMatchObject({ read: 'yes', write: 'yes', tables: 2, projects: ['Sales'] });
    expect(access.missing).toEqual([]);
  });

  it('says some when ALTER is granted table by table on only part of them', () => {
    const access = databaseAccess(orders, {
      visible: ['orders', 'returns'],
      grants: [{ on: 'table', table: 'orders', permissions: ['ALTER'] }],
    });
    expect(access).toMatchObject({ read: 'yes', write: 'some', missing: ['returns'] });
  });

  it('treats ALL as ALTER', () => {
    expect(
      databaseAccess(orders, {
        visible: ['orders', 'returns'],
        grants: [{ on: 'all-tables', permissions: ['ALL'] }],
      }).write
    ).toBe('yes');
  });

  it('a query grant reads but does not write', () => {
    const access = databaseAccess(orders, {
      visible: ['orders', 'returns'],
      grants: [{ on: 'all-tables', permissions: ['SELECT', 'DESCRIBE'] }],
    });
    expect(access).toMatchObject({ read: 'yes', write: 'no' });
  });

  it('visible tables with no grants at all are governed by IAM alone', () => {
    expect(databaseAccess(orders, { visible: ['orders', 'returns'], grants: [] }).write).toBe(
      'iam'
    );
  });

  it('a database the role cannot see reads no, and names its tables', () => {
    const access = databaseAccess(orders, {
      visible: { error: 'Database not found', denied: true },
      grants: [],
    });
    expect(access).toMatchObject({ read: 'no', write: 'no', missing: ['orders', 'returns'] });
  });

  it('says unknown, with why, when the grants cannot be read', () => {
    const access = databaseAccess(orders, {
      visible: ['orders', 'returns'],
      grants: { error: 'AccessDeniedException: not allowed lakeformation:ListPermissions' },
    });
    expect(access.write).toBe('unknown');
    expect(access.error).toMatch(/ListPermissions/);
  });
});

describe('grantFixes', () => {
  it('names only the databases with something to grant, with DESCRIBE and ALTER', () => {
    const ok = databaseAccess(orders, {
      visible: ['orders', 'returns'],
      grants: [{ on: 'all-tables', permissions: ['ALTER'] }],
    });
    const missing = { ...ok, database: 'stg_sales', write: 'no' as const };
    const fixes = grantFixes(ROLE, [ok, missing]);
    expect(fixes.commands).toEqual(['just metadata-sync-grant "stg_sales"']);
    expect(fixes.awsCli[1]).toContain('--permissions DESCRIBE ALTER');
  });
});
