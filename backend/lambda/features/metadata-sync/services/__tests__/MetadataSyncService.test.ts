import type { Table } from '@aws-sdk/client-glue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CatalogAsset, ProjectAsset } from '../../../../adapters/aws/DataZoneAdapter';
import { COLUMN_FORM } from '../../lib/smusText';
import { GLUE_SIDE, smusSide, type TableRecord } from '../../types';
import { MetadataSyncService, tablesInScope } from '../MetadataSyncService';

vi.mock('../../../../shared/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const listing = (assetId: string, table = 'orders', database = 'sales'): ProjectAsset => ({
  assetId,
  name: `${table} (${assetId})`,
  table: { database, name: table },
});

const glueTable = (comment?: string): Table => ({
  Name: 'orders',
  VersionId: '1',
  StorageDescriptor: {
    Columns: [{ Name: 'order_id', Type: 'bigint', ...(comment ? { Comment: comment } : {}) }],
  },
});

const asset = (assetId: string, description?: string): CatalogAsset => ({
  assetId,
  name: 'orders',
  glossaryTerms: [],
  listingId: `listing-${assetId}`,
  forms: description
    ? [
        {
          formName: COLUMN_FORM,
          content: JSON.stringify({
            columnsBusinessMetadata: [{ columnIdentifier: 'order_id', description }],
          }),
        },
      ]
    : [],
});

function harness() {
  const saved = new Map<string, TableRecord>();
  const getTable = vi.fn();
  const glue = {
    getTable,
    // A database read whole: whatever the test's getTable gives for it.
    getTables: vi.fn(async (database: string, catalog?: string) => {
      const table = await getTable(database, undefined, catalog);
      return table ? [table] : [];
    }),
    updateTable: vi.fn().mockResolvedValue(undefined),
  };
  const dataZone = { getAsset: vi.fn(), reviseAsset: vi.fn().mockResolvedValue(undefined) };
  const records = {
    getRecord: vi.fn(
      async (database: string, table: string) => saved.get(`${database}.${table}`) ?? null
    ),
    putRecord: vi.fn(async (record: TableRecord) => {
      saved.set(`${record.database}.${record.table}`, record);
    }),
  };
  const service = new MetadataSyncService(
    glue,
    dataZone,
    records,
    'dzd_1',
    () => new Date('2026-01-02T00:00:00.000Z')
  );
  return { glue, dataZone, records, saved, service };
}

const pass = (mode: 'preview' | 'run', assets: ProjectAsset[]) => ({
  mode,
  assets,
  snapshotAt: '2026-01-01T00:00:00.000Z',
});

describe('tablesInScope', () => {
  it('groups the assets of one table, and counts an asset found twice once', () => {
    const scopes = tablesInScope([
      listing('a'),
      listing('b'),
      listing('c', 'customers'),
      listing('a'),
    ]);
    expect(scopes.map((s) => [s.table, s.assets.length])).toEqual([
      ['customers', 1],
      ['orders', 2],
    ]);
  });
});

describe('MetadataSyncService', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => {
    h = harness();
  });

  it('previews what a run would write and writes nothing anywhere', async () => {
    h.glue.getTable.mockResolvedValue(glueTable('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));

    const report = await h.service.run(pass('preview', [listing('a')]));

    expect(report.totals).toEqual({ tables: 1, adoptions: 1, conflicts: 0, writes: 1, failed: 0 });
    expect(report.tables[0]?.sides.map((s) => [s.kind, s.outcome])).toEqual([
      ['glue', 'unchanged'],
      ['smus', 'would-write'],
    ]);
    expect(h.glue.updateTable).not.toHaveBeenCalled();
    expect(h.dataZone.reviseAsset).not.toHaveBeenCalled();
    expect(h.records.putRecord).not.toHaveBeenCalled();
  });

  it('copies a Glue comment to the asset, keeps it, and finds nothing to do on the next pass', async () => {
    h.glue.getTable.mockResolvedValue(glueTable('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));

    const report = await h.service.run(pass('run', [listing('a')]));

    expect(report.tables[0]?.sides[1]?.outcome).toBe('written');
    const [, revised, revision] = h.dataZone.reviseAsset.mock.calls[0] ?? [];
    expect(revised).toMatchObject({ assetId: 'a', listingId: 'listing-a' });
    expect(JSON.parse(revision.forms[0].content).columnsBusinessMetadata).toEqual([
      { columnIdentifier: 'order_id', description: 'The order.' },
    ]);
    const record = h.saved.get('sales.orders');
    expect(record?.text.order_id?.description?.value).toBe('The order.');
    expect(record?.left[smusSide('a')]?.order_id).toEqual({ description: 'The order.' });

    h.dataZone.getAsset.mockResolvedValue(asset('a', 'The order.'));
    const again = await h.service.run(pass('run', [listing('a')]));
    expect(again.tables).toEqual([]);
    expect(h.dataZone.reviseAsset).toHaveBeenCalledTimes(1);
  });

  it('puts the comment back on a table that was dropped and created again', async () => {
    h.glue.getTable.mockResolvedValue(glueTable('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'The order.'));
    await h.service.run(pass('run', [listing('a')]));

    h.glue.getTable.mockResolvedValue(glueTable());
    const report = await h.service.run(pass('run', [listing('a')]));

    expect(report.tables[0]?.sides[0]).toMatchObject({ kind: 'glue', outcome: 'written' });
    const [database, input, versionId] = h.glue.updateTable.mock.calls[0] ?? [];
    expect(database).toBe('sales');
    expect(versionId).toBe('1');
    expect(input.StorageDescriptor.Columns[0].Comment).toBe('The order.');
  });

  it('writes nothing for a field two places disagree on, and still sees it next time', async () => {
    h.glue.getTable.mockResolvedValue(glueTable('Glue says.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'SMUS says.'));

    const first = await h.service.run(pass('run', [listing('a')]));
    const second = await h.service.run(pass('run', [listing('a')]));

    for (const report of [first, second]) {
      expect(report.totals.conflicts).toBe(1);
      expect(report.tables[0]?.conflicts[0]?.sides).toEqual({
        [GLUE_SIDE]: 'Glue says.',
        [smusSide('a')]: 'SMUS says.',
      });
    }
    expect(h.glue.updateTable).not.toHaveBeenCalled();
    expect(h.dataZone.reviseAsset).not.toHaveBeenCalled();
  });

  it('reads the table again when a load commits between the read and the write', async () => {
    h.glue.getTable.mockResolvedValue(glueTable());
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'The order.'));
    const beaten = Object.assign(new Error('changed'), { name: 'ConcurrentModificationException' });
    h.glue.updateTable.mockRejectedValueOnce(beaten).mockResolvedValue(undefined);

    const report = await h.service.run(pass('run', [listing('a')]));

    expect(report.tables[0]?.sides[0]?.outcome).toBe('written');
    expect(h.glue.updateTable).toHaveBeenCalledTimes(2);
  });

  it('says a failed write and leaves that place to be tried again', async () => {
    h.glue.getTable.mockResolvedValue(glueTable('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));
    h.dataZone.reviseAsset.mockRejectedValue(new Error('AccessDeniedException: not a contributor'));

    const report = await h.service.run(pass('run', [listing('a')]));

    expect(report.totals.failed).toBe(1);
    expect(report.tables[0]?.sides[1]).toMatchObject({
      outcome: 'failed',
      error: 'AccessDeniedException: not a contributor',
    });
    expect(h.saved.get('sales.orders')?.left[smusSide('a')]).toBeUndefined();

    h.dataZone.reviseAsset.mockResolvedValue(undefined);
    const again = await h.service.run(pass('run', [listing('a')]));
    expect(again.tables[0]?.sides[1]?.outcome).toBe('written');
  });

  it('skips a view and a missing table without failing the pass', async () => {
    h.glue.getTable.mockImplementation(async (_db: string, name: string) =>
      name === 'orders'
        ? { ...glueTable(), ViewDefinition: {}, ViewOriginalText: 'SELECT 1 FROM elsewhere.t' }
        : null
    );
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'The order.'));

    const report = await h.service.run(pass('run', [listing('a'), listing('b', 'customers')]));

    expect(report.totals).toMatchObject({ tables: 2, failed: 0 });
    expect(h.glue.updateTable).not.toHaveBeenCalled();
  });

  it("gives a view over one table that table's text on its own asset, for the columns it has", async () => {
    const view: Table = {
      Name: 'orders_v',
      TableType: 'VIRTUAL_VIEW',
      ViewOriginalText: 'SELECT order_id FROM "sales"."orders"',
      StorageDescriptor: { Columns: [{ Name: 'order_id', Type: 'bigint' }] },
    };
    const base: Table = {
      Name: 'orders',
      VersionId: '1',
      Description: 'Every order.',
      StorageDescriptor: {
        Columns: [
          { Name: 'order_id', Type: 'bigint', Comment: 'The order.' },
          { Name: 'internal_note', Type: 'string', Comment: 'Not in the view.' },
        ],
      },
    };
    h.glue.getTable.mockImplementation(async (database: string) =>
      database === 'published' ? view : base
    );
    h.dataZone.getAsset.mockImplementation(async (_domain: string, id: string) => asset(id));

    const report = await h.service.run(
      pass('run', [listing('base'), listing('view', 'orders_v', 'published')])
    );

    expect(report.totals.tables).toBe(1);
    const [table] = report.tables;
    expect(table).toMatchObject({ database: 'sales', table: 'orders' });
    const onView = table?.sides.find((s) => s.side === smusSide('view'));
    expect(onView?.label).toContain('view published.orders_v');
    expect(onView?.writes.map((w) => w.key).sort()).toEqual(['#table', 'order_id']);
    const onBase = table?.sides.find((s) => s.side === smusSide('base'));
    expect(onBase?.writes.map((w) => w.key).sort()).toEqual([
      '#table',
      'internal_note',
      'order_id',
    ]);
    expect(h.glue.updateTable).not.toHaveBeenCalled();
  });

  it('leaves a view over two tables in scope alone: a join has no one table to follow', async () => {
    const join: Table = {
      Name: 'orders_v',
      TableType: 'VIRTUAL_VIEW',
      ViewOriginalText: 'SELECT * FROM sales.orders o JOIN sales.customers c ON 1=1',
    };
    h.glue.getTable.mockImplementation(async (database: string) =>
      database === 'published' ? join : glueTable('The order.')
    );
    h.dataZone.getAsset.mockImplementation(async (_domain: string, id: string) => asset(id));

    const report = await h.service.run(
      pass('preview', [
        listing('o'),
        listing('c', 'customers'),
        listing('view', 'orders_v', 'published'),
      ])
    );

    expect(report.totals.tables).toBe(3);
    const withViewAsset = report.tables.filter((t) =>
      t.sides.some((side) => side.side === smusSide('view'))
    );
    expect(withViewAsset.map((t) => `${t.database}.${t.table}`)).toEqual(['published.orders_v']);
  });

  it('carries what could not be read while finding the scope into the report', async () => {
    const report = await h.service.run({
      ...pass('preview', []),
      problems: ['The assets of project Pipeline could not be listed: AccessDenied'],
    });
    expect(report.problems).toEqual([
      'The assets of project Pipeline could not be listed: AccessDenied',
    ]);
  });

  it('groups the pass by project and database, and keeps a picked project that brought nothing', async () => {
    h.glue.getTable.mockImplementation(async (database: string) =>
      database === 'stg_sales' ? glueTable('The order.') : glueTable()
    );
    h.dataZone.getAsset.mockImplementation(async (_domain: string, id: string) => asset(id));

    const report = await h.service.run({
      ...pass('preview', [
        { ...listing('raw', 'orders', 'raw_sales'), projectId: 'p-sales' },
        { ...listing('stg', 'orders', 'stg_sales'), projectId: 'p-sales' },
        { ...listing('pub', 'orders', 'misc'), projectId: 'p-consumer' },
      ]),
      projects: [
        { projectId: 'p-sales', name: 'Sales', picked: true, assets: 2 },
        { projectId: 'p-finance', name: 'Finance', picked: true, assets: 0 },
        { projectId: 'p-consumer', name: 'Consumer', picked: false, assets: 1 },
      ],
    });

    expect(report.groups?.map((g) => [g.name, g.picked, g.tables])).toEqual([
      ['Finance', true, 0],
      ['Sales', true, 2],
      ['Consumer', false, 1],
    ]);
    const sales = report.groups?.find((g) => g.projectId === 'p-sales');
    expect(sales?.databases.map((d) => [d.database, d.inStep, d.writes])).toEqual([
      ['raw_sales', 1, 0],
      ['stg_sales', 0, 1],
    ]);
    expect(report.tables.map((t) => [t.database, t.projectId])).toEqual([['stg_sales', 'p-sales']]);
  });

  it('reads each database from Glue once, however many of its tables are in scope', async () => {
    h.glue.getTables.mockResolvedValue([
      { Name: 'orders', StorageDescriptor: { Columns: [] } },
      { Name: 'returns', StorageDescriptor: { Columns: [] } },
    ]);
    h.dataZone.getAsset.mockImplementation(async (_domain: string, id: string) => asset(id));

    const report = await h.service.run(pass('preview', [listing('a'), listing('b', 'returns')]));

    expect(h.glue.getTables).toHaveBeenCalledTimes(1);
    expect(report.totals.tables).toBe(2);
  });

  it('stops at the deadline, and a second slice does only what the first did not', async () => {
    h.glue.getTables.mockResolvedValue(
      ['t1', 't2', 't3'].map((Name) => ({ Name, StorageDescriptor: { Columns: [] } }))
    );
    h.dataZone.getAsset.mockImplementation(async (_domain: string, id: string) => asset(id));
    const assets = [listing('a', 't1'), listing('b', 't2'), listing('c', 't3')];

    const first = await h.service.pass({ ...pass('preview', assets), deadlineAt: 0 });
    expect(first).toMatchObject({ complete: false, passed: [] });

    const partial = await h.service.pass({
      ...pass('preview', assets),
      resume: [
        {
          result: { database: 'sales', table: 't1', adoptions: [], conflicts: [], sides: [] },
          views: 0,
        },
      ],
    });
    expect(partial.complete).toBe(true);
    expect(partial.passed.map((p) => p.result.table).sort()).toEqual(['t1', 't2', 't3']);
    expect(h.dataZone.getAsset).toHaveBeenCalledTimes(2);
  });
});

describe('MetadataSyncService: how a table stands, and one table by itself', () => {
  const places = {
    database: 'sales',
    table: 'orders',
    assets: [{ assetId: 'a', label: 'orders' }],
  };
  const twoColumns = (comment?: string): Table => ({
    Name: 'orders',
    VersionId: '1',
    StorageDescriptor: {
      Columns: [
        { Name: 'order_id', Type: 'bigint', ...(comment ? { Comment: comment } : {}) },
        { Name: 'placed_at', Type: 'timestamp' },
      ],
    },
  });

  it('keeps a row and the places for every table of a pass, described or not', async () => {
    const h = harness();
    h.glue.getTable.mockResolvedValue(twoColumns('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));

    const { passed } = await h.service.pass(pass('preview', [listing('a')]));

    expect(passed[0]?.row).toEqual({
      database: 'sales',
      table: 'orders',
      inGlue: 1,
      inSmus: 0,
      differ: 1,
      columns: 2,
      described: 1,
      tableDescribed: false,
      conflicts: 0,
      pending: 1,
      failed: 0,
      places: 2,
      lastChange: { at: expect.any(String), from: 'glue', fields: 1 },
    });
    expect(passed[0]?.places).toEqual({
      database: 'sales',
      table: 'orders',
      assets: [{ assetId: 'a', label: 'orders (a)' }],
    });
  });

  it('counts a field in conflict as described, and as waiting', async () => {
    const h = harness();
    h.glue.getTable.mockResolvedValue(twoColumns('Glue says.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'SMUS says.'));

    const synced = await h.service.syncOne(places, 'preview');

    expect(synced.row).toMatchObject({
      described: 1,
      conflicts: 1,
      pending: 0,
      inGlue: 1,
      inSmus: 1,
      differ: 1,
    });
    expect(synced.shown[GLUE_SIDE]?.order_id).toEqual({ description: 'Glue says.' });
    expect(h.glue.updateTable).not.toHaveBeenCalled();
  });

  it('syncs one table now from its kept places, with nothing left waiting', async () => {
    const h = harness();
    h.glue.getTable.mockResolvedValue(twoColumns('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));

    const synced = await h.service.syncOne(places, 'run');

    expect(h.dataZone.reviseAsset).toHaveBeenCalledTimes(1);
    expect(synced.row).toMatchObject({ described: 1, pending: 0, conflicts: 0 });
    expect(synced.record.text.order_id?.description?.value).toBe('The order.');
  });

  it('syncs only the picked tables, and goes on from where a slice stopped', async () => {
    const h = harness();
    h.glue.getTable.mockResolvedValue(twoColumns('The order.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a'));
    const picked = [places, { ...places, table: 'refunds' }];

    const first = await h.service.passPicked({ mode: 'run', places: picked, deadlineAt: 0 });
    expect(first).toEqual({ passed: [], complete: false });

    const progress = vi.fn();
    const one = await h.service.passPicked({ mode: 'run', places: [places], progress });
    expect(one.complete).toBe(true);
    expect(progress).toHaveBeenCalledWith(1, 1);

    const rest = await h.service.passPicked({ mode: 'run', places: picked, resume: one.passed });
    expect(rest.complete).toBe(true);
    expect(rest.passed.map((p) => p.result.table)).toEqual(['orders', 'refunds']);
    expect(rest.passed[1]).toMatchObject({
      views: 0,
      places: picked[1],
      row: { table: 'refunds' },
    });
    // Each table was read and written once: the resumed one was not done again.
    expect(h.dataZone.reviseAsset).toHaveBeenCalledTimes(2);
  });

  it('lets the winning kind settle a conflict when a rule is set', async () => {
    const h = harness();
    const ruled = new MetadataSyncService(
      h.glue,
      h.dataZone,
      h.records,
      'dzd_1',
      () => new Date('2026-01-02T00:00:00.000Z'),
      'smus'
    );
    h.glue.getTable.mockResolvedValue(twoColumns('Glue says.'));
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'SMUS says.'));

    const synced = await ruled.syncOne(places, 'run');

    expect(synced.result.conflicts).toEqual([]);
    expect(synced.result.adoptions[0]).toMatchObject({
      value: 'SMUS says.',
      lost: { [GLUE_SIDE]: 'Glue says.' },
    });
    expect(h.glue.updateTable).toHaveBeenCalledTimes(1);
  });

  it('says the table is not in Glue', async () => {
    const h = harness();
    h.glue.getTable.mockResolvedValue(null);
    h.dataZone.getAsset.mockResolvedValue(asset('a', 'SMUS says.'));

    const synced = await h.service.syncOne(places, 'preview');

    expect(synced.row).toMatchObject({ noGlue: true, columns: 1, described: 1 });
  });
});
