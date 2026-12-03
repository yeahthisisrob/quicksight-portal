import { describe, expect, it } from 'vitest';

import type { ColumnCatalogItem } from '@/shared/api/modules/data-catalog';

import { columnMatches, columnRows, describeColumnTie, kindOfColumn } from '../columnRows';

const smus = (over: Partial<NonNullable<ColumnCatalogItem['smus']>> = {}) => ({
  listingId: 'l1',
  name: 'orders',
  match: 'exact' as const,
  columnName: 'order_id',
  listingColumnCount: 12,
  glossaryTerms: [],
  ...over,
});

const item = (over: Partial<ColumnCatalogItem> = {}): ColumnCatalogItem => ({
  name: 'order_id',
  dataType: 'STRING',
  datasets: [
    { id: 'd1', name: 'Orders' },
    { id: 'd2', name: 'Revenue' },
  ],
  usedBy: { dashboards: 3, analyses: 1, visuals: 9 },
  usedByCalculated: [{ key: 'k', name: 'margin' }],
  ...over,
});

describe('kindOfColumn', () => {
  it('tells a named column from one its table does not name, and from no table at all', () => {
    expect(kindOfColumn(item({ smus: smus() }))).toBe('matched');
    expect(kindOfColumn(item({ smus: smus({ match: 'normalized' }) }))).toBe('matched');
    expect(
      kindOfColumn(item({ smus: smus({ match: 'listing-only', columnName: undefined }) }))
    ).toBe('unnamed');
    expect(kindOfColumn(item())).toBe('outside');
  });
});

describe('columnRows', () => {
  it('flattens what a person sorts and filters by', () => {
    const [row] = columnRows([item({ smus: smus({ description: 'The order.' }) })]);
    expect(row).toMatchObject({
      id: 'order_id',
      kind: 'matched',
      table: 'orders',
      description: 'The order.',
      type: 'string',
      datasetCount: 2,
      calculatedCount: 1,
      dashboards: 3,
      analyses: 1,
      visuals: 9,
    });
  });

  it('matches on the column, its description, its table or a dataset', () => {
    const [row] = columnRows([item({ smus: smus({ description: 'The order.' }) })]);
    if (!row) throw new Error('no row');
    expect(columnMatches(row, 'order_')).toBe(true);
    expect(columnMatches(row, 'the order')).toBe(true);
    expect(columnMatches(row, 'revenue')).toBe(true);
    expect(columnMatches(row, 'refund')).toBe(false);
  });
});

describe('describeColumnTie', () => {
  it('says why the column is where it is', () => {
    expect(describeColumnTie(item())).toContain('No dataset holding this column');
    expect(describeColumnTie(item({ smus: smus() }))).toBe('Matched to orders.order_id.');
    expect(
      describeColumnTie(item({ smus: smus({ match: 'listing-only', columnName: undefined }) }))
    ).toContain('not one of the 12 columns');
    expect(
      describeColumnTie(item({ smus: smus({ match: 'no-schema', columnName: undefined }) }))
    ).toContain('publishes no column list');
  });
});
