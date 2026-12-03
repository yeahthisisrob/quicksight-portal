/**
 * The pass told by project and database: for each SMUS project in scope, how
 * many table assets it brought, how many tables that came to, and per Glue
 * database how many were already in step and what was written, so a person
 * can see the sync covered what they picked.
 *
 * A picked project with no table assets is kept, with none: it is the one
 * that most needs saying (the role is usually not a member of it).
 */
import type {
  CatalogueRow,
  ColumnState,
  DatabaseGroup,
  ProjectGroup,
  TablePlaces,
  TableResult,
} from '../types';
import { TABLE_KEY } from '../types';

/** A project the scope was built from. */
export interface ScopeProject {
  projectId: string;
  name: string;
  picked: boolean;
  assets: number;
  problem?: string;
}

/** One table of the pass, with the view assets folded into it. */
export interface PassTable {
  result: TableResult;
  views: number;
  /** How the table stands, for the list of every table. Absent on a pass begun before it was kept. */
  row?: CatalogueRow;
  /** The places its text lives, so one table can be synced again without finding them. */
  places?: TablePlaces;
  /** Each of its columns by the state of its description. */
  columns?: Record<string, ColumnState>;
}

const UNKNOWN = 'Owner not known';

const settled = (t: TableResult) =>
  t.adoptions.length === 0 &&
  t.conflicts.length === 0 &&
  t.sides.every((s) => s.writes.length === 0 && s.outcome !== 'failed');

const byName = (a: DatabaseGroup, b: DatabaseGroup) => a.database.localeCompare(b.database);

export function groupScope(
  projects: readonly ScopeProject[],
  tables: readonly PassTable[]
): ProjectGroup[] {
  const groups = new Map<string | undefined, ProjectGroup>();
  for (const project of projects) {
    groups.set(project.projectId, {
      projectId: project.projectId,
      name: project.name,
      picked: project.picked,
      assets: project.assets,
      tables: 0,
      views: 0,
      ...(project.problem ? { problem: project.problem } : {}),
      databases: [],
    });
  }
  for (const { result, views } of tables) {
    let group = groups.get(result.projectId);
    if (!group) {
      group = {
        ...(result.projectId ? { projectId: result.projectId } : {}),
        name: result.projectId ?? UNKNOWN,
        picked: false,
        assets: 0,
        tables: 0,
        views: 0,
        databases: [],
      };
      groups.set(result.projectId, group);
    }
    group.tables += 1;
    group.views += views;
    let database = group.databases.find((d) => d.database === result.database);
    if (!database) {
      database = {
        database: result.database,
        tables: 0,
        inStep: 0,
        writes: 0,
        tableWrites: 0,
        conflicts: 0,
        failed: 0,
      };
      group.databases.push(database);
    }
    database.tables += 1;
    if (settled(result)) database.inStep += 1;
    database.conflicts += result.conflicts.length;
    for (const side of result.sides) {
      if (side.outcome === 'failed') database.failed += 1;
      if (side.outcome !== 'written' && side.outcome !== 'would-write') continue;
      database.writes += side.writes.length;
      database.tableWrites += side.writes.filter((w) => w.key === TABLE_KEY).length;
    }
  }
  for (const group of groups.values()) group.databases.sort(byName);
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.picked) - Number(a.picked) ||
      Number(!a.projectId) - Number(!b.projectId) ||
      a.name.localeCompare(b.name)
  );
}
