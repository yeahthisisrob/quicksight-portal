import { describe, expect, it } from 'vitest';

import type { MetadataSyncCatalogueRow } from '@/shared/api/modules/metadataSync';

import { changedWithin, kindOfTable, tableRows } from '../catalogue';

const row = (over: Partial<MetadataSyncCatalogueRow> = {}): MetadataSyncCatalogueRow => ({
  database: 'sales',
  table: 'orders',
  columns: 4,
  described: 4,
  tableDescribed: true,
  conflicts: 0,
  pending: 0,
  failed: 0,
  places: 2,
  ...over,
});

const catalogue = (tables: MetadataSyncCatalogueRow[]) => ({
  builtAt: '2026-01-02T00:00:00.000Z',
  mode: 'preview' as const,
  survivorship: 'steward' as const,
  writes: true,
  projects: [{ id: 'p1', name: 'Sales producers' }],
  tables,
});

describe('kindOfTable', () => {
  it('is the most pressing thing true of the table', () => {
    expect(kindOfTable(row({ conflicts: 1, failed: 1, pending: 3 }))).toBe('steward');
    expect(kindOfTable(row({ failed: 1, pending: 3 }))).toBe('failed');
    expect(kindOfTable(row({ pending: 3 }))).toBe('pending');
    expect(kindOfTable(row({ described: 0, tableDescribed: false }))).toBe('bare');
    expect(kindOfTable(row({ described: 2 }))).toBe('partial');
    expect(kindOfTable(row({ tableDescribed: false }))).toBe('partial');
    expect(kindOfTable(row())).toBe('complete');
  });
});

describe('tableRows', () => {
  it('puts what needs a person first, then the least described', () => {
    const rows = tableRows(
      catalogue([
        row({ table: 'done' }),
        row({ table: 'half', described: 2 }),
        row({ table: 'empty', described: 0, tableDescribed: false }),
        row({ table: 'quarter', described: 1 }),
        row({ table: 'disputed', conflicts: 2, projectId: 'p1' }),
      ])
    );
    expect(rows.map((r) => r.table)).toEqual(['disputed', 'empty', 'quarter', 'half', 'done']);
    expect(rows[0]).toMatchObject({ name: 'sales.disputed', project: 'Sales producers' });
  });
});

describe('changedWithin', () => {
  const now = Date.parse('2026-01-10T00:00:00.000Z');
  const hours = (n: number) => now - n * 3_600_000;

  it('puts a change in every span it is inside, so a day-old one is in the week too', () => {
    expect(changedWithin(hours(2), now)).toEqual(['Last 24 hours', 'Last 7 days', 'Last 30 days']);
    expect(changedWithin(hours(72), now)).toEqual(['Last 7 days', 'Last 30 days']);
    expect(changedWithin(hours(24 * 20), now)).toEqual(['Last 30 days']);
    expect(changedWithin(hours(24 * 90), now)).toEqual(['Earlier']);
    expect(changedWithin(0, now)).toEqual(['Never']);
  });
});
