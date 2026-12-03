/**
 * The catalog as one thing: every table the portal knows of, joined from
 * the three places it learns of them, and how far each one reaches.
 *
 * - the metadata sync's last pass: every table in the lake it covers, how
 *   much of it is described, what waits for a person, when its text changed;
 * - the SMUS export: the tables published as assets, and the QuickSight
 *   datasets, dashboards and analyses that read each;
 * - the QuickSight export: the columns datasets expose, tied back to SMUS.
 *
 * A table's reach is how far along that line it gets: known, published in
 * SMUS, read by a dataset, on a dashboard. Each step holds the next, so the
 * counts make a funnel. The same tables roll up by project and by database,
 * and the columns and datasets hang off them, so one filter means the same
 * thing at every grain. No React, no network; unit-tested.
 */
import type { ColumnRow } from '@/features/data-catalog';
import type { TableKind, TableRow } from '@/features/metadata-sync';

import type { SmusCatalogAssetSummary } from '@/shared/api/modules/data-catalog';
import type { MetadataSyncColumnState } from '@/shared/api/modules/metadataSync';

export type Grain = 'projects' | 'databases' | 'tables' | 'columns' | 'datasets';
export const GRAINS: readonly Grain[] = ['projects', 'databases', 'tables', 'columns', 'datasets'];
export const DEFAULT_GRAIN: Grain = 'tables';

/** How far a table reaches, each step inside the one before. */
export const REACH = { known: 0, published: 1, dataset: 2, dashboard: 3 } as const;
export type Reach = (typeof REACH)[keyof typeof REACH];

/** A synced table's state, or `unsynced` for one only the SMUS export knows. */
export type TableState = TableKind | 'unsynced';

export interface TableNode {
  id: string;
  database: string;
  table: string;
  /** database.table */
  name: string;
  project: string;
  /** The table as the metadata sync last found it. */
  sync?: TableRow;
  /** The asset it is published as in SMUS. */
  asset?: SmusCatalogAssetSummary;
  /** Every listing that publishes it, by id: how a column finds its table. */
  listingIds: string[];
  state: TableState;
  columns: number;
  /** Columns with a description; unknown for a table the sync does not cover. */
  described?: number;
  /** 0 to 1; -1 when unknown, so it sorts under every known one. */
  coverage: number;
  reach: Reach;
  /** Names of the QuickSight datasets reading it. */
  datasets: string[];
  datasetCount: number;
  dashboards: number;
  analyses: number;
  /** Fields waiting for a person. */
  waiting: number;
  /** When its text last changed, in milliseconds; 0 when it never has. */
  changedAt: number;
}

const UNKNOWN = -1;
const keyOf = (database: string, table: string) => `${database}.${table}`.toLowerCase();

function reachOf(asset: SmusCatalogAssetSummary | undefined, datasets: number): Reach {
  if (!asset) return REACH.known;
  if (datasets === 0) return REACH.published;
  return asset.usage.dashboards > 0 ? REACH.dashboard : REACH.dataset;
}

/**
 * Every table once: the synced ones in the order the steward's list has
 * them (what needs a person first), then the ones only SMUS knows. A table
 * published as several assets keeps the first and every dataset of each.
 */
export function tableNodes(
  synced: readonly TableRow[],
  assets: readonly SmusCatalogAssetSummary[]
): TableNode[] {
  const byTable = new Map<string, SmusCatalogAssetSummary[]>();
  for (const asset of assets) {
    const key = asset.table
      ? keyOf(asset.table.database, asset.table.name)
      : `listing:${asset.listingId}`;
    byTable.set(key, [...(byTable.get(key) ?? []), asset]);
  }
  const node = (
    id: string,
    sync: TableRow | undefined,
    published: readonly SmusCatalogAssetSummary[]
  ): TableNode => {
    const asset = published[0];
    const datasets = [...new Set(published.flatMap((a) => a.datasets.map((d) => d.name)))].sort();
    const database = sync?.database ?? asset?.table?.database ?? '';
    const table = sync?.table ?? asset?.table?.name ?? asset?.name ?? '';
    return {
      id,
      database,
      table,
      name: database ? `${database}.${table}` : table,
      project: sync?.project || asset?.projectName || '',
      ...(sync ? { sync } : {}),
      ...(asset ? { asset } : {}),
      listingIds: published.map((a) => a.listingId),
      state: sync?.kind ?? 'unsynced',
      columns: sync?.columns ?? asset?.columnCount ?? 0,
      ...(sync ? { described: sync.described } : {}),
      coverage: sync?.coverage ?? UNKNOWN,
      reach: reachOf(
        asset && {
          ...asset,
          usage: {
            dashboards: Math.max(...published.map((a) => a.usage.dashboards)),
            analyses: Math.max(...published.map((a) => a.usage.analyses)),
          },
        },
        datasets.length
      ),
      datasets,
      datasetCount: datasets.length,
      dashboards: Math.max(0, ...published.map((a) => a.usage.dashboards)),
      analyses: Math.max(0, ...published.map((a) => a.usage.analyses)),
      waiting: sync?.conflicts ?? 0,
      changedAt: sync?.changedAt ?? 0,
    };
  };
  const out = synced.map((sync) => {
    const id = keyOf(sync.database, sync.table);
    const published = byTable.get(id) ?? [];
    byTable.delete(id);
    return node(id, sync, published);
  });
  for (const [id, published] of byTable) out.push(node(id, undefined, published));
  return out;
}

/** `needle` comes trimmed and lower-cased. */
export const tableNodeMatches = (row: TableNode, needle: string) =>
  row.name.toLowerCase().includes(needle) ||
  row.project.toLowerCase().includes(needle) ||
  (row.asset?.description?.toLowerCase().includes(needle) ?? false);

export interface FunnelStage {
  reach: Reach;
  count: number;
  /** Of the columns counted at this stage whose description is known, the share described. */
  described?: number;
}

const share = (rows: readonly TableNode[]) => {
  const known = rows.filter((r) => r.described !== undefined);
  const columns = known.reduce((n, r) => n + r.columns, 0);
  return columns === 0 ? undefined : known.reduce((n, r) => n + (r.described ?? 0), 0) / columns;
};

const REACHES = Object.values(REACH);

/** How many tables get at least as far as each step, and how well described those are. */
export function tableFunnel(rows: readonly TableNode[]): FunnelStage[] {
  return REACHES.map((reach) => {
    const reached = rows.filter((r) => r.reach >= reach);
    const described = share(reached);
    return { reach, count: reached.length, ...(described === undefined ? {} : { described }) };
  });
}

/** One column a QuickSight dataset exposes, placed under the table it comes from. */
export interface ColumnNode extends ColumnRow {
  project: string;
  database: string;
  /** database.table of the table it comes from, the SMUS asset's name without one, or ''. */
  tableName: string;
  /** The id of the table node it is under, when the catalog has one. */
  tableId?: string;
  /**
   * Its description across Glue and SMUS, as the metadata sync last found
   * it; `unknown` when the sync does not cover its table or has not read it.
   */
  text: MetadataSyncColumnState | 'unknown';
  datasetNames: string[];
}

/** What the sync says of each table's columns, by table node id. */
export type ColumnStates = ReadonlyMap<string, Record<string, MetadataSyncColumnState>>;

/** A column takes its project, database and table from the table node, so a pick means the same at both grains. */
export function columnNodes(
  columns: readonly ColumnRow[],
  tables: readonly TableNode[],
  states: ColumnStates = new Map()
): ColumnNode[] {
  const byListing = new Map(tables.flatMap((table) => table.listingIds.map((id) => [id, table])));
  return columns.map((column) => {
    const table = column.smus ? byListing.get(column.smus.listingId) : undefined;
    const known = table ? states.get(table.id) : undefined;
    // Glue's names are lower case; SMUS's spelling of the column is the one tied to it.
    const name = (column.smus?.columnName ?? column.name).toLowerCase();
    return {
      ...column,
      ...(table ? { tableId: table.id } : {}),
      text: known?.[name] ?? 'unknown',
      project: table?.project ?? column.smus?.projectName ?? '',
      database: table?.database ?? '',
      tableName: table?.name ?? column.table,
      datasetNames: column.datasets.map((d) => d.name),
    };
  });
}

/**
 * The same line counted in columns: every column of the tables, those of
 * the published ones, the ones a dataset exposes, the ones on a dashboard.
 * The first two are sums over `tables`; only exposed columns are listed.
 */
export function columnFunnel(
  tables: readonly TableNode[],
  columns: readonly ColumnNode[]
): FunnelStage[] {
  const sum = (rows: readonly TableNode[]) => rows.reduce((n, r) => n + r.columns, 0);
  const published = tables.filter((t) => t.reach >= REACH.published);
  const described = (rows: readonly ColumnNode[]) =>
    rows.length === 0 ? undefined : rows.filter((c) => c.description).length / rows.length;
  const onDashboard = columns.filter((c) => c.dashboards > 0);
  const stage = (reach: Reach, count: number, of: number | undefined): FunnelStage => ({
    reach,
    count,
    ...(of === undefined ? {} : { described: of }),
  });
  return [
    stage(REACH.known, Math.max(sum(tables), columns.length), share(tables)),
    stage(
      REACH.published,
      Math.max(sum(published), columns.filter((c) => c.smus).length),
      share(published)
    ),
    stage(REACH.dataset, columns.length, described(columns)),
    stage(REACH.dashboard, onDashboard.length, described(onDashboard)),
  ];
}

/** A column is listed because a dataset exposes it, so it reaches a dataset at least. */
export const columnReach = (column: ColumnNode): Reach =>
  column.dashboards > 0 ? REACH.dashboard : REACH.dataset;

/** Tables rolled up: a project, or a database. */
export interface GroupNode {
  id: string;
  name: string;
  /** For a database: the projects its tables belong to. */
  projects: string[];
  tables: number;
  /** Of its tables, the ones the metadata sync covers. */
  synced: number;
  columns: number;
  /** 0 to 1 over the tables the sync covers; -1 when it covers none. */
  coverage: number;
  published: number;
  inDatasets: number;
  onDashboards: number;
  waiting: number;
  changedAt: number;
}

const NO_PROJECT = 'No project';
export const projectOf = (row: { project: string }) => row.project || NO_PROJECT;

export function groupNodes(tables: readonly TableNode[], by: 'project' | 'database'): GroupNode[] {
  const groups = new Map<string, TableNode[]>();
  for (const table of tables) {
    const key = by === 'project' ? projectOf(table) : table.database || 'No database';
    groups.set(key, [...(groups.get(key) ?? []), table]);
  }
  return [...groups]
    .map(([name, rows]) => ({
      id: name,
      name,
      projects: [...new Set(rows.map(projectOf))].sort(),
      tables: rows.length,
      synced: rows.filter((r) => r.sync).length,
      columns: rows.reduce((n, r) => n + r.columns, 0),
      coverage: share(rows) ?? UNKNOWN,
      published: rows.filter((r) => r.reach >= REACH.published).length,
      inDatasets: rows.filter((r) => r.reach >= REACH.dataset).length,
      onDashboards: rows.filter((r) => r.reach >= REACH.dashboard).length,
      waiting: rows.reduce((n, r) => n + r.waiting, 0),
      changedAt: Math.max(0, ...rows.map((r) => r.changedAt)),
    }))
    .sort(
      (a, b) =>
        b.onDashboards - a.onDashboards || b.tables - a.tables || a.name.localeCompare(b.name)
    );
}

/** One QuickSight dataset: the tables it reads and the columns it exposes. */
export interface DatasetNode {
  id: string;
  name: string;
  projects: string[];
  /** database.table of each table it reads. */
  tables: string[];
  tableCount: number;
  columns: number;
  /** Of its columns, the ones tied to a column SMUS names. */
  matched: number;
  /** Of its columns, the ones with a description in SMUS. */
  described: number;
  /** Its columns used on a dashboard. */
  onDashboards: number;
}

export function datasetNodes(
  tables: readonly TableNode[],
  columns: readonly ColumnNode[]
): DatasetNode[] {
  const out = new Map<string, DatasetNode>();
  const at = (name: string) => {
    const found = out.get(name);
    if (found) return found;
    const made: DatasetNode = {
      id: name,
      name,
      projects: [],
      tables: [],
      tableCount: 0,
      columns: 0,
      matched: 0,
      described: 0,
      onDashboards: 0,
    };
    out.set(name, made);
    return made;
  };
  for (const table of tables) {
    for (const name of table.datasets) {
      const dataset = at(name);
      dataset.tables.push(table.name);
      if (table.project && !dataset.projects.includes(table.project)) {
        dataset.projects.push(table.project);
      }
    }
  }
  for (const column of columns) {
    for (const name of column.datasetNames) {
      const dataset = at(name);
      dataset.columns += 1;
      if (column.kind === 'matched') dataset.matched += 1;
      if (column.description) dataset.described += 1;
      if (column.dashboards > 0) dataset.onDashboards += 1;
    }
  }
  return [...out.values()]
    .map((dataset) => ({ ...dataset, tableCount: dataset.tables.length }))
    .sort((a, b) => b.columns - a.columns || a.name.localeCompare(b.name));
}

/** A share as a whole percent; a dash when there is nothing to take it of. */
export const percentOf = (part: number, whole: number) =>
  whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`;
