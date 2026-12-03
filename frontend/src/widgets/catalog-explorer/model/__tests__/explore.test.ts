import { describe, expect, it } from 'vitest';

import { type ColumnRow, columnRows } from '@/features/data-catalog';
import { tableRows } from '@/features/metadata-sync';

import type { SmusCatalogAssetSummary } from '@/shared/api/modules/data-catalog';
import type { MetadataSyncCatalogueRow } from '@/shared/api/modules/metadataSync';

import {
  columnFunnel,
  columnNodes,
  columnReach,
  datasetNodes,
  groupNodes,
  REACH,
  tableFunnel,
  tableNodes,
} from '../explore';

const sync = (table: string, over: Partial<MetadataSyncCatalogueRow> = {}) => ({
  database: 'sales',
  table,
  projectId: 'p1',
  columns: 10,
  described: 5,
  tableDescribed: true,
  conflicts: 0,
  pending: 0,
  failed: 0,
  places: 2,
  ...over,
});

const synced = (rows: MetadataSyncCatalogueRow[]) =>
  tableRows({
    builtAt: '2026-01-02T00:00:00.000Z',
    mode: 'preview',
    survivorship: 'steward',
    writes: true,
    projects: [{ id: 'p1', name: 'Producers' }],
    tables: rows,
  });

const asset = (
  name: string,
  datasets: string[],
  dashboards: number,
  over: Partial<SmusCatalogAssetSummary> = {}
): SmusCatalogAssetSummary => ({
  listingId: `l-${name}`,
  assetId: `a-${name}`,
  name,
  projectName: 'Consumers',
  table: { database: 'sales', name },
  glossaryTerms: [],
  columnCount: 10,
  calculatedFieldCount: 0,
  usage: { dashboards, analyses: 0 },
  datasets: datasets.map((d) => ({ id: d, name: d, matchType: 'source-table' as const })),
  ...over,
});

const column = (
  name: string,
  listing: string | undefined,
  dashboards: number,
  datasets: string[]
) =>
  columnRows([
    {
      name,
      dataType: 'STRING',
      datasets: datasets.map((d) => ({ id: d, name: d })),
      usedBy: { dashboards, analyses: 0, visuals: dashboards },
      usedByCalculated: [],
      ...(listing
        ? {
            smus: {
              listingId: `l-${listing}`,
              name: listing,
              match: 'exact' as const,
              columnName: name,
              listingColumnCount: 10,
              glossaryTerms: [],
              description: 'Described.',
            },
          }
        : {}),
    },
  ])[0] as ColumnRow;

const tables = tableNodes(
  synced([
    sync('raw', { described: 0, tableDescribed: false }),
    sync('listed'),
    sync('read', { described: 8, conflicts: 2 }),
    sync('shown', { described: 10 }),
  ]),
  [
    asset('listed', [], 0),
    asset('read', ['Orders'], 0),
    asset('shown', ['Orders', 'Revenue'], 3),
    asset('shown', ['Exec'], 1, { listingId: 'l-shown-2' }),
    asset('elsewhere', [], 0, { table: { database: 'other', name: 'elsewhere' } }),
  ]
);
const byName = (name: string) => {
  const found = tables.find((t) => t.table === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
};

describe('tableNodes', () => {
  it('joins a synced table to the asset that publishes it, and says how far it reaches', () => {
    expect(byName('raw')).toMatchObject({
      reach: REACH.known,
      state: 'bare',
      project: 'Producers',
    });
    expect(byName('listed').reach).toBe(REACH.published);
    expect(byName('read')).toMatchObject({ reach: REACH.dataset, waiting: 2, state: 'steward' });
    expect(byName('shown')).toMatchObject({ reach: REACH.dashboard, dashboards: 3 });
  });

  it('keeps every dataset of a table published more than once', () => {
    expect(byName('shown').datasets).toEqual(['Exec', 'Orders', 'Revenue']);
    expect(byName('shown').listingIds).toEqual(['l-shown', 'l-shown-2']);
  });

  it('lists a table only SMUS knows, with its description coverage unknown', () => {
    expect(byName('elsewhere')).toMatchObject({
      state: 'unsynced',
      project: 'Consumers',
      database: 'other',
      coverage: -1,
      reach: REACH.published,
    });
    expect(byName('elsewhere').described).toBeUndefined();
  });
});

describe('tableFunnel', () => {
  it('counts what gets at least as far as each step, and how described that is', () => {
    expect(tableFunnel(tables)).toEqual([
      { reach: REACH.known, count: 5, described: 23 / 40 },
      { reach: REACH.published, count: 4, described: 23 / 30 },
      { reach: REACH.dataset, count: 2, described: 18 / 20 },
      { reach: REACH.dashboard, count: 1, described: 1 },
    ]);
  });
});

const columns = columnNodes(
  [
    column('order_id', 'shown', 2, ['Orders', 'Revenue']),
    column('region', 'read', 0, ['Orders']),
    column('adhoc', undefined, 0, ['Scratch']),
  ],
  tables,
  new Map([['sales.shown', { order_id: 'differs' as const }]])
);

describe('columnNodes', () => {
  it("puts a column under its table, with the table's project and database", () => {
    expect(columns[0]).toMatchObject({
      project: 'Producers',
      database: 'sales',
      tableName: 'sales.shown',
      tableId: 'sales.shown',
      datasetNames: ['Orders', 'Revenue'],
    });
    expect(columns[2]).toMatchObject({ project: '', database: '', tableName: '' });
  });

  it('says how the description stands where the sync has read the table, and unknown elsewhere', () => {
    expect(columns.map((c) => c.text)).toEqual(['differs', 'unknown', 'unknown']);
  });

  it('reaches a dataset at least, and a dashboard when one uses it', () => {
    expect(columns.map(columnReach)).toEqual([REACH.dashboard, REACH.dataset, REACH.dataset]);
  });

  it('counts the same line in columns', () => {
    expect(columnFunnel(tables, columns).map((s) => s.count)).toEqual([50, 40, 3, 1]);
  });
});

describe('groupNodes', () => {
  it('rolls the tables up by project and by database', () => {
    const projects = groupNodes(tables, 'project');
    expect(projects.find((p) => p.name === 'Producers')).toMatchObject({
      tables: 4,
      synced: 4,
      columns: 40,
      published: 3,
      inDatasets: 2,
      onDashboards: 1,
      waiting: 2,
      coverage: 23 / 40,
    });
    expect(groupNodes(tables, 'database').map((d) => d.name)).toEqual(['sales', 'other']);
  });
});

describe('datasetNodes', () => {
  it('lists each dataset with the tables it reads and what its columns are tied to', () => {
    const datasets = datasetNodes(tables, columns);
    expect(datasets.find((d) => d.name === 'Orders')).toMatchObject({
      tables: ['sales.read', 'sales.shown'],
      tableCount: 2,
      columns: 2,
      matched: 2,
      described: 2,
      onDashboards: 1,
    });
    expect(datasets.find((d) => d.name === 'Scratch')).toMatchObject({
      tableCount: 0,
      columns: 1,
      matched: 0,
    });
  });
});
