/**
 * Whether the portal's role can do what the sync needs, database by
 * database, before a pass finds out by failing: read each table's metadata
 * (Lake Formation DESCRIBE, seen as the role seeing the table at all) and
 * rewrite it (ALTER, read from the role's own Lake Formation grants). The
 * grant is a data lake admin's to make, so the answer carries the command.
 *
 * A database Lake Formation does not govern answers with no grants at all
 * while its tables are plainly visible: IAM alone decides there, and the
 * stack's write access is what counts.
 */
import type { LakeFormationGrant } from '../../../adapters/aws/LakeFormationAdapter';
import { DEFAULT_CATALOGS, grantCommands } from '../../../shared/services/datasets/athenaAccess';

/** Tables named before the rest are counted. */
const MAX_NAMED = 5;
const SYNC_TABLE_PERMISSIONS = ['DESCRIBE', 'ALTER'];

type ReadAccess = 'yes' | 'some' | 'no' | 'unknown';
type WriteAccess = 'yes' | 'some' | 'no' | 'iam' | 'unknown';

/** One table in scope, with the project that brought it. */
export interface ScopedTable {
  database: string;
  catalog?: string;
  table: string;
  project?: string;
}

export interface DatabaseAccess {
  database: string;
  catalog?: string;
  /** The projects whose tables are in this database, by name. */
  projects: string[];
  tables: number;
  read: ReadAccess;
  write: WriteAccess;
  /** Tables the role cannot read, or cannot write, at most a few. */
  missing: string[];
  /** Why a check could not be made, when it could not. */
  error?: string;
}

export interface DatabaseReads {
  /** The tables the role sees in the database, or why it could not look. */
  visible: string[] | { error: string; denied: boolean };
  /** The role's own Lake Formation grants there, or why they could not be read. */
  grants: LakeFormationGrant[] | { error: string };
}

const lower = (s: string) => s.toLowerCase();
const catalogOf = (catalog?: string) =>
  catalog && !DEFAULT_CATALOGS.has(catalog.toLowerCase()) ? catalog : undefined;
const databaseKey = (database: string, catalog?: string) =>
  `${catalogOf(catalog) ?? ''}|${database}`;

/** The databases the tables are in, each with its tables and projects. */
export function databasesOf(tables: readonly ScopedTable[]) {
  const byKey = new Map<
    string,
    { database: string; catalog?: string; tables: Set<string>; projects: Set<string> }
  >();
  for (const t of tables) {
    const key = databaseKey(t.database, t.catalog);
    const catalog = catalogOf(t.catalog);
    const group = byKey.get(key) ?? {
      database: t.database,
      ...(catalog ? { catalog } : {}),
      tables: new Set<string>(),
      projects: new Set<string>(),
    };
    group.tables.add(t.table);
    if (t.project) group.projects.add(t.project);
    byKey.set(key, group);
  }
  return [...byKey.entries()]
    .map(([key, g]) => ({ key, ...g }))
    .sort((a, b) => a.database.localeCompare(b.database));
}

const grants = (permissions: readonly string[], needed: string) =>
  permissions.includes('ALL') || permissions.includes(needed);

function writeAccess(
  wanted: string[],
  read: ReadAccess,
  lf: LakeFormationGrant[]
): { write: WriteAccess; unwritable: string[] } {
  if (lf.some((g) => g.on === 'all-tables' && grants(g.permissions, 'ALTER'))) {
    return { write: 'yes', unwritable: [] };
  }
  const writable = new Set(
    lf
      .filter((g) => g.on === 'table' && g.table && grants(g.permissions, 'ALTER'))
      .map((g) => lower(g.table as string))
  );
  const unwritable = wanted.filter((t) => !writable.has(lower(t)));
  if (unwritable.length === 0) return { write: 'yes', unwritable };
  if (lf.length === 0 && read === 'yes') return { write: 'iam', unwritable: [] };
  return { write: unwritable.length < wanted.length ? 'some' : 'no', unwritable };
}

/** One database's access, from what the role saw and what it was granted. */
export function databaseAccess(
  group: ReturnType<typeof databasesOf>[number],
  reads: DatabaseReads
): DatabaseAccess {
  const wanted = [...group.tables].sort();
  const base = {
    database: group.database,
    ...(group.catalog ? { catalog: group.catalog } : {}),
    projects: [...group.projects].sort(),
    tables: wanted.length,
  };

  let read: ReadAccess;
  let hidden: string[] = [];
  let error: string | undefined;
  if (Array.isArray(reads.visible)) {
    const seen = new Set(reads.visible.map(lower));
    hidden = wanted.filter((t) => !seen.has(lower(t)));
    read = hidden.length === 0 ? 'yes' : hidden.length === wanted.length ? 'no' : 'some';
  } else {
    read = reads.visible.denied ? 'no' : 'unknown';
    hidden = reads.visible.denied ? wanted : [];
    error = reads.visible.denied ? undefined : reads.visible.error;
  }

  if (!Array.isArray(reads.grants)) {
    return {
      ...base,
      read,
      write: 'unknown',
      missing: hidden.slice(0, MAX_NAMED),
      error: error ?? `Its grants could not be read: ${reads.grants.error}`,
    };
  }
  const { write, unwritable } = writeAccess(wanted, read, reads.grants);
  const missing = [...new Set([...hidden, ...unwritable])].slice(0, MAX_NAMED);
  return { ...base, read, write, missing, ...(error ? { error } : {}) };
}

/** The databases still to grant, as one `just` command per catalog and the plain CLI calls. */
export function grantFixes(role: string, databases: readonly DatabaseAccess[]) {
  const needs = databases.filter(
    (d) => d.read === 'no' || d.read === 'some' || d.write === 'no' || d.write === 'some'
  );
  const byCatalog = new Map<string, string[]>();
  for (const d of needs) {
    byCatalog.set(d.catalog ?? '', [...(byCatalog.get(d.catalog ?? '') ?? []), d.database]);
  }
  return {
    commands: [...byCatalog.entries()].map(
      ([catalog, names]) =>
        `just metadata-sync-grant "${names.join(',')}"${catalog ? ` catalog=${catalog}` : ''}`
    ),
    awsCli: [...byCatalog.entries()].flatMap(([catalog, names]) =>
      names.flatMap((name) =>
        grantCommands(role, name, catalog || undefined, SYNC_TABLE_PERMISSIONS)
      )
    ),
  };
}
