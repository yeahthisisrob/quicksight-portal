/**
 * MetadataSyncService - one pass over every table in scope: read the Glue
 * table and each of its assets, merge three ways against the table's
 * record, and either say what would change (a preview, which writes nothing
 * anywhere) or write it.
 *
 * A view that selects from exactly one table in scope is a pointer to it:
 * its asset is synced as one more asset of that table, limited to the
 * columns the view has, so text written on a producer's table reaches the
 * view people browse. A view's own Glue text is never written; whoever
 * publishes the view recreates it from SQL.
 *
 * A place that is missing or cannot be read is left out of the merge for
 * that table and said so; it never fails the pass. A write that fails leaves
 * that place's baseline where it was, so the next pass tries again.
 */
import type { Table } from '@aws-sdk/client-glue';

import type { CatalogAsset, ProjectAsset } from '../../../adapters/aws/DataZoneAdapter';
import type { GlueAdapter } from '../../../adapters/aws/GlueAdapter';
import { errorMessage } from '../../../shared/utils/errorMessage';
import { logger } from '../../../shared/utils/logger';
import { columnStates } from '../lib/columnStates';
import { glueShown, glueTableInput } from '../lib/glueText';
import { applyWrites, baselineAfter, emptyRecord, mergeTable } from '../lib/merge';
import { groupScope, type PassTable, type ScopeProject } from '../lib/scopeGroups';
import { smusRevision, smusShown } from '../lib/smusText';
import { isView, referencedTables, viewSql } from '../lib/viewSql';
import {
  type CatalogueRow,
  type ColumnState,
  type FieldWrite,
  GLUE_SIDE,
  type Shown,
  type SideId,
  type SideKind,
  type SideResult,
  type SyncMode,
  type SyncReport,
  smusSide,
  TABLE_KEY,
  type TablePlaces,
  type TableRecord,
  type TableResult,
} from '../types';
import type { SyncRecords } from './MetadataSyncStore';

/**
 * Tables synced at once. The clients retry adaptively, slowing themselves
 * when DataZone or Glue throttles, so the pass runs as wide as the APIs let
 * it rather than at a guess that is safe everywhere.
 */
const CONCURRENCY = 16;
/** Reads of a Glue table before giving up on a write a load keeps beating. */
const GLUE_ATTEMPTS = 3;

interface AssetWriter {
  getAsset(domainId: string, assetId: string): Promise<CatalogAsset | null>;
  reviseAsset(
    domainId: string,
    asset: Pick<CatalogAsset, 'assetId' | 'listingId'>,
    revision: ReturnType<typeof smusRevision>
  ): Promise<void>;
}

type TableReader = Pick<GlueAdapter, 'getTable' | 'getTables' | 'updateTable'>;

interface PassInput {
  mode: SyncMode;
  /** Every asset in scope: the snapshot's listings and the chosen projects' own assets. */
  assets: readonly ProjectAsset[];
  snapshotAt: string;
  /** What could not be read while finding the scope, carried into the report. */
  problems?: string[];
  /** The projects the scope was built from, for the report's groups. */
  projects?: readonly ScopeProject[];
  /** Start no table after this (epoch ms): the pass stops, to be resumed. */
  deadlineAt?: number | null;
  /** Tables an earlier slice of this pass already did; they are not done again. */
  resume?: readonly PassTable[];
  jobId?: string;
  startedBy?: string;
  progress?: (done: number, total: number) => Promise<void>;
}

/** An asset that is one more place a table's text goes, and the columns it may take. */
interface ScopedAsset {
  assetId: string;
  label: string;
  /** Set for a view's asset: only these columns exist there. */
  columns?: Set<string>;
}

interface TableScope {
  catalog?: string;
  database: string;
  table: string;
  /** The project that owns the table's asset: the first asset that names one. */
  projectId?: string;
  assets: ScopedAsset[];
}

type GlueRead = { table: Table | null } | { error: string };

/** One table synced: its result, how it stands, and what was read to decide. */
export interface TableSync {
  result: TableResult;
  row: CatalogueRow;
  /** The record as it stands after the merge. */
  record: TableRecord;
  /** What each place read showed. */
  shown: Record<SideId, Shown>;
  /** For a view's asset, the only columns it has. */
  limits: Record<SideId, string[]>;
  /** Each column by the state of its description. */
  columns: Record<string, ColumnState>;
}

const placesOf = (scope: TableScope): TablePlaces => ({
  ...(scope.catalog ? { catalog: scope.catalog } : {}),
  database: scope.database,
  table: scope.table,
  ...(scope.projectId ? { projectId: scope.projectId } : {}),
  assets: scope.assets.map((asset) => ({
    assetId: asset.assetId,
    label: asset.label,
    ...(asset.columns ? { columns: [...asset.columns] } : {}),
  })),
});

const scopeOf = (places: TablePlaces): TableScope => ({
  ...places,
  assets: places.assets.map((asset) => ({
    assetId: asset.assetId,
    label: asset.label,
    ...(asset.columns ? { columns: new Set(asset.columns) } : {}),
  })),
});

/** How a table stands: how much of it is described anywhere, and what is waiting. */
function rowOf(
  scope: TableScope,
  result: TableResult,
  record: TableRecord,
  shown: Record<SideId, Shown>
): CatalogueRow {
  const glue = shown[GLUE_SIDE];
  const columns = Object.keys(glue ?? record.text).filter((key) => key !== TABLE_KEY);
  const disputed = new Set(
    result.conflicts.filter((c) => c.field === 'description').map((c) => c.key)
  );
  const has = (key: string) =>
    Boolean(record.text[key]?.description?.value) ||
    disputed.has(key) ||
    Object.values(shown).some((side) => Boolean(side[key]?.description?.trim()));
  const says = (side: Shown | undefined, key: string) => Boolean(side?.[key]?.description?.trim());
  const assets = Object.entries(shown).filter(([side]) => side !== GLUE_SIDE);
  const differ = new Set([
    ...result.conflicts.map((c) => `${c.key}:${c.field}`),
    ...result.sides.flatMap((s) => s.writes.map((w) => `${w.key}:${w.field}`)),
  ]);
  const last = record.history[0];
  return {
    database: scope.database,
    table: scope.table,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(last
      ? {
          lastChange: {
            at: last.at,
            from: last.from,
            fields: record.history.filter((change) => change.at === last.at).length,
          },
        }
      : {}),
    inGlue: columns.filter((key) => says(glue, key)).length,
    inSmus: columns.filter((key) => assets.some(([, side]) => says(side, key))).length,
    differ: differ.size,
    columns: columns.length,
    described: columns.filter(has).length,
    tableDescribed: has(TABLE_KEY),
    conflicts: result.conflicts.length,
    pending: result.sides
      .filter((s) => s.outcome === 'would-write' || s.outcome === 'failed')
      .reduce((n, s) => n + s.writes.length, 0),
    failed: result.sides.filter((s) => s.outcome === 'failed').length,
    places: result.sides.length,
    ...(result.sides.some((s) => s.kind === 'glue' && s.outcome === 'missing')
      ? { noGlue: true as const }
      : {}),
  };
}

/** A pass in numbers: every table it read, and what it found or wrote in them. */
export function totalsOf(results: readonly TableResult[]): SyncReport['totals'] {
  const sides = results.flatMap((t) => t.sides);
  return {
    tables: results.length,
    adoptions: results.reduce((n, t) => n + t.adoptions.length, 0),
    conflicts: results.reduce((n, t) => n + t.conflicts.length, 0),
    writes: sides
      .filter((s) => s.outcome === 'written' || s.outcome === 'would-write')
      .reduce((n, s) => n + s.writes.length, 0),
    failed: sides.filter((s) => s.outcome === 'failed').length,
  };
}

const tableKey = (database: string, table: string) => `${database}.${table}`.toLowerCase();

/** The tables the assets stand for; several assets of one table are that table's places. */
export function tablesInScope(assets: readonly ProjectAsset[]): TableScope[] {
  const byTable = new Map<string, TableScope>();
  const seen = new Set<string>();
  for (const asset of assets) {
    if (!asset.table?.database || !asset.table.name || !asset.assetId || seen.has(asset.assetId)) {
      continue;
    }
    seen.add(asset.assetId);
    const key = tableKey(asset.table.database, asset.table.name);
    const scope = byTable.get(key) ?? {
      catalog: asset.table.catalog,
      database: asset.table.database,
      table: asset.table.name,
      assets: [],
    };
    scope.catalog ??= asset.table.catalog;
    scope.projectId ??= asset.projectId;
    scope.assets.push({ assetId: asset.assetId, label: asset.name });
    byTable.set(key, scope);
  }
  return [...byTable.values()].sort((x, y) =>
    tableKey(x.database, x.table).localeCompare(tableKey(y.database, y.table))
  );
}

/**
 * Fold each pointer view into the table it reads: its assets become that
 * table's, limited to the view's columns, and the view is no longer a table
 * of its own. A view over no table in scope, or over several, stays as it
 * is: a join has no one table to take its words from.
 */
function foldViews(scopes: TableScope[], glue: Map<TableScope, GlueRead>): TableScope[] {
  const tables = scopes.filter((scope) => {
    const read = glue.get(scope);
    return !(read && 'table' in read && read.table && isView(read.table));
  });
  const byKey = new Map(tables.map((scope) => [tableKey(scope.database, scope.table), scope]));
  const databases = [...new Set(tables.map((scope) => scope.database))];
  const kept: TableScope[] = [...tables];
  for (const scope of scopes) {
    const read = glue.get(scope);
    const view = read && 'table' in read ? read.table : null;
    if (!view || !isView(view)) {
      continue;
    }
    const sql = viewSql(view);
    const reads = new Set<TableScope>();
    for (const database of databases) {
      for (const name of referencedTables(sql, database)) {
        const base = byKey.get(tableKey(database, name));
        if (base) reads.add(base);
      }
    }
    const [base] = [...reads];
    if (reads.size !== 1 || !base) {
      kept.push(scope);
      continue;
    }
    const columns = new Set(
      [...(view.StorageDescriptor?.Columns ?? []), ...(view.PartitionKeys ?? [])]
        .map((column) => column.Name)
        .filter((name): name is string => Boolean(name))
    );
    for (const asset of scope.assets) {
      base.assets.push({
        assetId: asset.assetId,
        label: `${asset.label} (view ${scope.database}.${scope.table})`,
        columns,
      });
    }
  }
  return kept;
}

export class MetadataSyncService {
  public constructor(
    private readonly glue: TableReader,
    private readonly dataZone: AssetWriter,
    private readonly records: SyncRecords,
    private readonly domainId: string,
    private readonly now: () => Date = () => new Date(),
    /** The kind of place that wins a conflict; absent, a person picks. */
    private readonly winner?: SideKind
  ) {}

  /**
   * One table by itself, from the places the last pass resolved for it:
   * a steward's look at how it stands (a preview) or a write of it now.
   */
  public async syncOne(places: TablePlaces, mode: SyncMode): Promise<TableSync> {
    const scope = scopeOf(places);
    let read: GlueRead;
    try {
      read = { table: await this.glue.getTable(scope.database, scope.table, scope.catalog) };
    } catch (error) {
      read = { error: errorMessage(error) };
    }
    return this.syncTable(scope, mode, read);
  }

  /**
   * Sync only these tables, from the places the last pass kept for each,
   * until the deadline. Says whether every one is done; when not, run it
   * again with these results as `resume`.
   */
  public async passPicked(input: {
    mode: SyncMode;
    places: readonly TablePlaces[];
    deadlineAt?: number | null;
    resume?: readonly PassTable[];
    progress?: (done: number, total: number) => Promise<void>;
  }): Promise<{ passed: PassTable[]; complete: boolean }> {
    const passed: PassTable[] = [...(input.resume ?? [])];
    const finished = new Set(passed.map((p) => tableKey(p.result.database, p.result.table)));
    const todo = input.places.filter((p) => !finished.has(tableKey(p.database, p.table)));
    let done = passed.length;
    const open = () => input.deadlineAt == null || this.now().getTime() < input.deadlineAt;
    await this.pooled(
      todo,
      async (places) => {
        const synced = await this.syncOne(places, input.mode);
        passed.push({
          result: synced.result,
          views: places.assets.filter((asset) => asset.columns).length,
          row: synced.row,
          places,
          columns: synced.columns,
        });
        done += 1;
        await input.progress?.(done, input.places.length);
      },
      open
    );
    return { passed, complete: done >= input.places.length };
  }

  /** One whole pass: every table in scope, then the report. */
  public async run(input: PassInput): Promise<SyncReport> {
    const startedAt = this.now().toISOString();
    const { passed } = await this.pass(input);
    return this.report(input, passed, startedAt);
  }

  /**
   * Sync the tables in scope that `resume` has not, until the deadline. Each
   * database is read from Glue whole, a page of 100 tables to a call. Says
   * whether every table is done; when not, run it again with these results
   * as `resume` to go on where it stopped.
   */
  public async pass(input: PassInput): Promise<{ passed: PassTable[]; complete: boolean }> {
    const found = tablesInScope(input.assets);
    const glue = await this.readGlue(found);
    const scopes = foldViews(found, glue);
    const passed: PassTable[] = [...(input.resume ?? [])];
    const finished = new Set(passed.map((p) => tableKey(p.result.database, p.result.table)));
    const todo = scopes.filter((scope) => !finished.has(tableKey(scope.database, scope.table)));
    let done = passed.length;
    const open = () => input.deadlineAt == null || this.now().getTime() < input.deadlineAt;
    await this.pooled(
      todo,
      async (scope) => {
        const synced = await this.syncTable(scope, input.mode, glue.get(scope) ?? { table: null });
        passed.push({
          result: synced.result,
          views: scope.assets.filter((asset) => asset.columns).length,
          row: synced.row,
          places: placesOf(scope),
          columns: synced.columns,
        });
        done += 1;
        await input.progress?.(done, scopes.length);
      },
      open
    );
    return { passed, complete: done >= scopes.length };
  }

  /** Every database the tables are in, read whole; a table Glue does not list is missing. */
  private async readGlue(found: TableScope[]): Promise<Map<TableScope, GlueRead>> {
    const byDatabase = new Map<string, TableScope[]>();
    for (const scope of found) {
      const key = `${scope.catalog ?? ''}|${scope.database}`;
      byDatabase.set(key, [...(byDatabase.get(key) ?? []), scope]);
    }
    const glue = new Map<TableScope, GlueRead>();
    await this.pooled([...byDatabase.values()], async (scopes) => {
      const [first] = scopes;
      if (!first) return;
      try {
        const tables = await this.glue.getTables(first.database, first.catalog);
        const byName = new Map(tables.map((t) => [(t.Name ?? '').toLowerCase(), t]));
        for (const scope of scopes) {
          glue.set(scope, { table: byName.get(scope.table.toLowerCase()) ?? null });
        }
      } catch (error) {
        for (const scope of scopes) glue.set(scope, { error: errorMessage(error) });
      }
    });
    return glue;
  }

  /** The report of a pass, from every table's result. */
  public report(input: PassInput, passed: readonly PassTable[], startedAt: string): SyncReport {
    const results = passed.map((p) => p.result);
    const tables = results
      .filter(
        (t) =>
          t.adoptions.length > 0 ||
          t.conflicts.length > 0 ||
          t.sides.some((s) => s.writes.length > 0 || s.outcome === 'failed')
      )
      .sort((a, b) => `${a.database}.${a.table}`.localeCompare(`${b.database}.${b.table}`));
    return {
      version: 1,
      mode: input.mode,
      ...(input.jobId ? { jobId: input.jobId } : {}),
      ...(input.startedBy ? { startedBy: input.startedBy } : {}),
      startedAt,
      finishedAt: this.now().toISOString(),
      snapshotAt: input.snapshotAt,
      ...(input.problems?.length ? { problems: input.problems } : {}),
      groups: groupScope(input.projects ?? [], passed),
      totals: totalsOf(results),
      tables,
    };
  }

  /** Run `work` over every item, a few at a time, taking none once `open` says no. */
  private async pooled<T>(
    items: readonly T[],
    work: (item: T) => Promise<void>,
    open: () => boolean = () => true
  ): Promise<void> {
    const queue = [...items];
    const worker = async () => {
      for (
        let item = open() ? queue.shift() : undefined;
        item !== undefined;
        item = open() ? queue.shift() : undefined
      ) {
        await work(item);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  }

  private async syncTable(scope: TableScope, mode: SyncMode, read: GlueRead): Promise<TableSync> {
    const { database, table } = scope;
    const now = this.now().toISOString();
    const sides: SideResult[] = [];
    const shown: Record<SideId, Shown> = {};
    const assets = new Map<SideId, CatalogAsset>();

    const glue: SideResult = {
      side: GLUE_SIDE,
      kind: 'glue',
      label: `${database}.${table}`,
      outcome: 'unchanged',
      writes: [],
    };
    sides.push(glue);
    if ('error' in read) {
      glue.outcome = 'failed';
      glue.error = read.error;
    } else if (!read.table) {
      glue.outcome = 'missing';
    } else if (isView(read.table)) {
      glue.outcome = 'skipped';
      glue.error = 'A view: its text belongs to whoever publishes it';
    } else {
      shown[GLUE_SIDE] = glueShown(read.table);
    }

    const limits = new Map<SideId, Set<string>>();
    for (const scoped of scope.assets) {
      const side = smusSide(scoped.assetId);
      if (scoped.columns) limits.set(side, scoped.columns);
      const result: SideResult = {
        side,
        kind: 'smus',
        label: scoped.label,
        outcome: 'unchanged',
        writes: [],
      };
      sides.push(result);
      try {
        const asset = await this.dataZone.getAsset(this.domainId, scoped.assetId);
        if (asset) {
          assets.set(side, asset);
          shown[side] = smusShown(asset, table);
        } else {
          result.outcome = 'missing';
        }
      } catch (error) {
        result.outcome = 'failed';
        result.error = errorMessage(error);
      }
    }

    const before =
      (await this.records.getRecord(database, table)) ?? emptyRecord(database, table, now);
    const merged = mergeTable(before, shown, now, this.winner);
    const record = merged.record;

    for (const result of sides) {
      const limit = limits.get(result.side);
      // A view's asset takes the table's own text and only the columns the view has.
      const writes = merged.writes[result.side]?.filter(
        (write) => !limit || write.key === TABLE_KEY || limit.has(write.key)
      );
      const was = shown[result.side];
      if (!writes || !was) {
        continue;
      }
      result.writes = writes;
      if (mode === 'preview') {
        result.outcome = writes.length > 0 ? 'would-write' : 'unchanged';
        continue;
      }
      let after = was;
      if (writes.length > 0) {
        try {
          if (result.kind === 'glue') {
            await this.writeGlue(scope, writes);
          } else {
            const asset = assets.get(result.side) as CatalogAsset;
            await this.dataZone.reviseAsset(this.domainId, asset, smusRevision(asset, writes));
          }
          result.outcome = 'written';
          after = applyWrites(was, writes);
        } catch (error) {
          result.outcome = 'failed';
          result.error = errorMessage(error);
          logger.warn('Metadata sync write failed', { database, table, side: result.side, error });
          continue;
        }
      }
      record.left[result.side] = baselineAfter(
        before.left[result.side],
        after,
        merged.conflicts,
        result.side
      );
    }

    if (mode === 'run' && JSON.stringify(record) !== JSON.stringify(before)) {
      if (Object.keys(record.text).length > 0) {
        await this.records.putRecord({ ...record, updatedAt: now });
      }
    }
    const result: TableResult = {
      database,
      table,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      adoptions: merged.adoptions,
      conflicts: merged.conflicts,
      sides,
    };
    const found = {
      result,
      record,
      shown,
      limits: Object.fromEntries([...limits].map(([side, columns]) => [side, [...columns]])),
    };
    return { ...found, row: rowOf(scope, result, record, shown), columns: columnStates(found) };
  }

  /** Read, write at the version read, and read again when a load committed in between. */
  private async writeGlue(scope: TableScope, writes: readonly FieldWrite[]): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      const table = await this.glue.getTable(scope.database, scope.table, scope.catalog);
      if (!table) {
        throw new Error(`Glue table ${scope.database}.${scope.table} is gone`);
      }
      try {
        await this.glue.updateTable(
          scope.database,
          glueTableInput(table, writes),
          table.VersionId,
          scope.catalog
        );
        return;
      } catch (error) {
        if (
          (error as Error).name !== 'ConcurrentModificationException' ||
          attempt >= GLUE_ATTEMPTS
        ) {
          throw error;
        }
      }
    }
  }
}
