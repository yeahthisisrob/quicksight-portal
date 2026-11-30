/**
 * The metadata sync report told the way a person checks it: by SMUS project,
 * then by Glue database, then the tables that changed, each
 * saying whether the text is the table's own or its columns'.
 */
import type {
  MetadataSyncDatabaseGroup,
  MetadataSyncProjectGroup,
  MetadataSyncReport,
  MetadataSyncTableResult,
} from '@/shared/api/modules/metadataSync';

export const TABLE_KEY = '#table';

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** The changed tables of one database of one project. */
export function changedTables(
  report: MetadataSyncReport,
  project: MetadataSyncProjectGroup,
  database: MetadataSyncDatabaseGroup
): MetadataSyncTableResult[] {
  return report.tables.filter(
    (t) => t.database === database.database && t.projectId === project.projectId
  );
}

/**
 * What a table's change is about: its own text, its columns, or both, e.g.
 * "table description + 2 columns". Writes and adoptions both count; a field
 * written to several places is one field.
 */
export function grainOf(table: MetadataSyncTableResult): string {
  const fields = new Set<string>();
  const columns = new Set<string>();
  const keys = [
    ...table.sides.flatMap((s) => s.writes.map((w) => ({ key: w.key, field: w.field }))),
    ...table.adoptions,
    ...table.conflicts,
  ];
  for (const { key, field } of keys) {
    if (key === TABLE_KEY) fields.add(field === 'businessName' ? 'business name' : 'description');
    else columns.add(key);
  }
  const parts = [
    ...(fields.size > 0 ? [`table ${[...fields].sort().join(' and ')}`] : []),
    ...(columns.size > 0 ? [plural(columns.size, 'column')] : []),
  ];
  return parts.join(' + ') || 'no field';
}

/** A database or project in a word: in step, or what is left to do there. */
export function outcomeOf(
  counts: Pick<MetadataSyncDatabaseGroup, 'tables' | 'writes' | 'conflicts' | 'failed'>,
  preview: boolean
): { tone: 'success' | 'pending' | 'warning' | 'error'; label: string } {
  if (counts.failed > 0)
    return { tone: 'error', label: `${plural(counts.failed, 'place')} failed` };
  if (counts.conflicts > 0) return { tone: 'warning', label: plural(counts.conflicts, 'conflict') };
  if (counts.writes > 0) {
    return {
      tone: preview ? 'pending' : 'success',
      label: `${plural(counts.writes, 'field')} ${preview ? 'to write' : 'written'}`,
    };
  }
  return { tone: 'success', label: counts.tables === 0 ? 'No tables' : 'In step' };
}

/** A project's databases summed, for its header row. */
export function projectTotals(project: MetadataSyncProjectGroup) {
  return project.databases.reduce(
    (sum, d) => ({
      tables: sum.tables + d.tables,
      writes: sum.writes + d.writes,
      conflicts: sum.conflicts + d.conflicts,
      failed: sum.failed + d.failed,
    }),
    { tables: 0, writes: 0, conflicts: 0, failed: 0 }
  );
}

/** Why a picked project brought nothing, when it did: the one thing a person must fix. */
export function emptyReason(project: MetadataSyncProjectGroup): string | null {
  if (project.problem) return project.problem;
  if (project.picked && project.assets === 0) {
    return "No table assets the portal's role can see. DataZone shows a project's assets only to its members: give the role a contributor seat in it.";
  }
  return null;
}
