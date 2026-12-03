/**
 * Every table the sync covers as the last pass found it, sorted so what
 * needs a person comes first and the least described next. Each table is
 * one kind, the most pressing thing true of it. The catalog explorer lists
 * them, joined to what else the portal knows of each.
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
  /** When its text last changed, in milliseconds; 0 when it never has. */
  changedAt: number;
}

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const NEVER = 'Never';
/** The spans a change falls in, newest first: the order they are offered in. */
export const CHANGED_SPANS = ['Last 24 hours', 'Last 7 days', 'Last 30 days', 'Earlier', NEVER];

/** Every span a change at `at` is inside: one a day old is in the week and the month too. */
export function changedWithin(at: number, now: number): string[] {
  if (at === 0) return [NEVER];
  const days = (now - at) / DAY_MS;
  if (days > MONTH_DAYS) return ['Earlier'];
  return CHANGED_SPANS.slice(days <= 1 ? 0 : days <= WEEK_DAYS ? 1 : 2, 3);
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
      changedAt: row.lastChange ? Date.parse(row.lastChange.at) : 0,
    }))
    .sort(
      (a, b) =>
        TABLE_KINDS.indexOf(a.kind) - TABLE_KINDS.indexOf(b.kind) ||
        a.coverage - b.coverage ||
        a.name.localeCompare(b.name)
    );
}

/** The survivorship rule in words. */
export const SURVIVORSHIP_LABEL: Record<MetadataSyncSurvivorship, string> = {
  steward: 'A person picks',
  smus: 'SageMaker Unified Studio wins',
  glue: 'Glue wins',
};
