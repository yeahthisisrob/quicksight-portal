import { describe, expect, it, vi } from 'vitest';

import { checkAccess } from '../accessCheck';

describe('checkAccess', () => {
  it('checks each database once, by project, and gives the grant for what is missing', async () => {
    const readers = {
      listTableNames: vi.fn(async (database: string) =>
        database === 'raw' ? ['orders', 'customers'] : []
      ),
      listGrants: vi.fn(async (_role: string, database: string) =>
        database === 'raw'
          ? [{ on: 'all-tables' as const, permissions: ['DESCRIBE', 'ALTER'] }]
          : []
      ),
    };
    const report = await checkAccess({
      scope: {
        assets: [
          {
            assetId: 'a',
            name: 'orders',
            projectId: 'p',
            table: { database: 'raw', name: 'orders' },
          },
          {
            assetId: 'b',
            name: 'customers',
            projectId: 'p',
            table: { database: 'raw', name: 'customers' },
          },
          {
            assetId: 'c',
            name: 'orders',
            projectId: 'p',
            table: { database: 'stg', name: 'orders' },
          },
        ],
        projects: [{ projectId: 'p', name: 'Sales', picked: true, assets: 3 }],
        problems: [],
      },
      role: 'arn:aws:iam::1:role/Portal',
      writesDeployed: true,
      domain: { id: 'dzd_1', region: 'us-east-1' },
      readers,
      now: () => new Date('2026-01-01T00:00:00Z'),
    });
    expect(readers.listTableNames).toHaveBeenCalledTimes(2);
    expect(report.databases.map((d) => [d.database, d.projects, d.read, d.write])).toEqual([
      ['raw', ['Sales'], 'yes', 'yes'],
      ['stg', ['Sales'], 'no', 'no'],
    ]);
    expect(report.commands).toEqual(['just metadata-sync-grant "stg"']);
    expect(report.seatCommand).toBeUndefined();
  });

  it('gives one seat command for the picked projects the role found nothing in', async () => {
    const report = await checkAccess({
      scope: {
        assets: [],
        projects: [
          { projectId: 'f', name: 'Finance', picked: true, assets: 0 },
          { projectId: 'c', name: 'Contracts', picked: false, assets: 0 },
        ],
        problems: [],
      },
      role: 'arn:aws:iam::1:role/Portal',
      writesDeployed: true,
      domain: { id: 'dzd_1', region: 'us-east-1' },
      readers: { listTableNames: vi.fn(), listGrants: vi.fn() },
    });
    expect(report.seatCommand).toBe(
      'just smus-grant dzd_1 "Finance" us-east-1 QuicksightPortalStack PROJECT_CONTRIBUTOR'
    );
  });
});
