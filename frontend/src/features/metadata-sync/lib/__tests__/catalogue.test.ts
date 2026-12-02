import { describe, expect, it } from 'vitest';

import type { MetadataSyncCatalogueRow } from '@/shared/api/modules/metadataSync';

import { catalogueTotals, kindOfTable, percent, tableMatches, tableRows } from '../catalogue';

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

  it('matches by table, database or project', () => {
    const [found] = tableRows(catalogue([row({ projectId: 'p1' })]));
    expect(found && tableMatches(found, 'sales.ord')).toBe(true);
    expect(found && tableMatches(found, 'producers')).toBe(true);
    expect(found && tableMatches(found, 'finance')).toBe(false);
  });
});

describe('catalogueTotals', () => {
  it('adds up the columns, what is described and what waits', () => {
    const totals = catalogueTotals(
      tableRows(
        catalogue([
          row({ conflicts: 2 }),
          row({ table: 'b', described: 1, pending: 3 }),
          row({ table: 'c', described: 0, tableDescribed: false }),
        ])
      )
    );
    expect(totals).toEqual({
      tables: 3,
      columns: 12,
      described: 5,
      conflicts: 2,
      conflictTables: 1,
      pending: 3,
      bare: 1,
    });
    expect(percent(totals.described, totals.columns)).toBe('42%');
    expect(percent(0, 0)).toBe('—');
  });
});
