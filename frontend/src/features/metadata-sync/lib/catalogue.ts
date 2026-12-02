/**
 * The steward's list: every table the sync covers as the last pass found
 * it, sorted so what needs a person comes first and the least described
 * next. Each table is one kind, the most pressing thing true of it.
 */
import type {
  MetadataSyncCatalogue,
  MetadataSyncCatalogueRow,
  MetadataSyncSurvivorship,
} from '@/shared/api/modules/metadataSync';

export type TableKind = 'steward' | 'failed' | 'pending' | 'bare' | 'partial' | 'complete';

/** Most pressing first: the order of the filter, and of the list. */
const TABLE_KINDS: readonly TableKind[] = [
  'steward',
  'failed',
  'pending',
  'bare',
  'partial',
  'complete',
];

export interface TableRow extends MetadataSyncCatalogueRow {
  id: string;
  /** database.table */
  name: string;
  project: string;
  kind: TableKind;
  /** Described columns over all columns, 0 to 1; 1 for a table with none that has its own text. */
  coverage: number;
}

export function kindOfTable(row: MetadataSyncCatalogueRow): TableKind {
  if (row.conflicts > 0) return 'steward';
  if (row.failed > 0) return 'failed';
  if (row.pending > 0) return 'pending';
  if (row.described === 0 && !row.tableDescribed) return 'bare';
  return row.described < row.columns || !row.tableDescribed ? 'partial' : 'complete';
}

const coverageOf = (row: MetadataSyncCatalogueRow) =>
  row.columns === 0 ? Number(row.tableDescribed) : row.described / row.columns;

export function tableRows(catalogue: MetadataSyncCatalogue): TableRow[] {
  const names = new Map(catalogue.projects.map((p) => [p.id, p.name]));
  return catalogue.tables
    .map((row) => ({
      ...row,
      id: `${row.database}.${row.table}`,
      name: `${row.database}.${row.table}`,
      project: row.projectId ? (names.get(row.projectId) ?? row.projectId) : '',
      kind: kindOfTable(row),
      coverage: coverageOf(row),
    }))
    .sort(
      (a, b) =>
        TABLE_KINDS.indexOf(a.kind) - TABLE_KINDS.indexOf(b.kind) ||
        a.coverage - b.coverage ||
        a.name.localeCompare(b.name)
    );
}

/** `needle` comes trimmed and lower-cased: matches the table, its database or its project. */
export const tableMatches = (row: TableRow, needle: string) =>
  row.name.toLowerCase().includes(needle) || row.project.toLowerCase().includes(needle);

export interface CatalogueTotals {
  tables: number;
  columns: number;
  described: number;
  /** Fields waiting for a person, and the tables they are in. */
  conflicts: number;
  conflictTables: number;
  pending: number;
  bare: number;
}

export function catalogueTotals(rows: readonly TableRow[]): CatalogueTotals {
  const sum = (pick: (row: TableRow) => number) => rows.reduce((n, row) => n + pick(row), 0);
  return {
    tables: rows.length,
    columns: sum((r) => r.columns),
    described: sum((r) => r.described),
    conflicts: sum((r) => r.conflicts),
    conflictTables: rows.filter((r) => r.conflicts > 0).length,
    pending: sum((r) => r.pending),
    bare: rows.filter((r) => r.kind === 'bare').length,
  };
}

export const percent = (part: number, whole: number) =>
  whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`;

/** The survivorship rule in words. */
export const SURVIVORSHIP_LABEL: Record<MetadataSyncSurvivorship, string> = {
  steward: 'A person picks',
  smus: 'SageMaker Unified Studio wins',
  glue: 'Glue wins',
};
