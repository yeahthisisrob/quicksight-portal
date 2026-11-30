/**
 * The access check: for everything the sync covers, whether the portal's
 * role is a member of each project picked, whether the stack lets it write,
 * and, per database, whether Lake Formation lets it read and rewrite the
 * tables. One answer for the card, with the grant to run for the rest.
 */
import type { LakeFormationGrant } from '../../../adapters/aws/LakeFormationAdapter';
import { errorMessage } from '../../../shared/utils/errorMessage';
import {
  type DatabaseAccess,
  type DatabaseReads,
  databaseAccess,
  databasesOf,
  grantFixes,
} from '../lib/access';
import type { ScopeProject } from '../lib/scopeGroups';
import type { ResolvedScope } from './syncScope';

/** Databases checked at once. */
const CONCURRENCY = 4;

export interface AccessReport {
  /** The IAM role the portal runs as: the principal every grant names. */
  role: string;
  /** The stack was deployed with the sync's write access (glue:UpdateTable, asset revisions). */
  writesDeployed: boolean;
  projects: ScopeProject[];
  databases: DatabaseAccess[];
  /** One `just metadata-sync-grant` per catalog with something to grant; empty when nothing is. */
  commands: string[];
  /** The same grants as AWS CLI calls. */
  awsCli: string[];
  /** Gives the role a contributor seat in each picked project it found nothing in; absent when none. */
  seatCommand?: string;
  problems: string[];
  checkedAt: string;
}

interface Readers {
  listTableNames(database: string, catalogId?: string): Promise<string[]>;
  listGrants(role: string, database: string, catalogId?: string): Promise<LakeFormationGrant[]>;
}

export async function checkAccess(input: {
  scope: ResolvedScope;
  role: string;
  writesDeployed: boolean;
  /** The SMUS domain and its region, for the seat command. */
  domain: { id: string; region: string };
  readers: Readers;
  now?: () => Date;
}): Promise<AccessReport> {
  const { scope, role, readers } = input;
  const names = new Map(scope.projects.map((p) => [p.projectId, p.name]));
  const groups = databasesOf(
    scope.assets.map((a) => ({
      database: a.table.database,
      ...(a.table.catalog ? { catalog: a.table.catalog } : {}),
      table: a.table.name,
      ...(a.projectId ? { project: names.get(a.projectId) ?? a.projectId } : {}),
    }))
  );

  const databases: DatabaseAccess[] = new Array(groups.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < groups.length; i = next++) {
      const group = groups[i];
      if (!group) continue;
      const [visible, grants] = await Promise.all([
        readers
          .listTableNames(group.database, group.catalog)
          .catch((error): DatabaseReads['visible'] => ({
            error: errorMessage(error),
            denied: /EntityNotFound|AccessDenied/.test(String(error?.name ?? '')),
          })),
        readers
          .listGrants(role, group.database, group.catalog)
          .catch((error): DatabaseReads['grants'] => ({ error: errorMessage(error) })),
      ]);
      databases[i] = databaseAccess(group, { visible, grants });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, groups.length) }, worker));

  const unseen = scope.projects.filter((p) => p.picked && (p.assets === 0 || p.problem));
  return {
    role,
    writesDeployed: input.writesDeployed,
    ...(unseen.length
      ? {
          seatCommand: `just smus-grant ${input.domain.id} "${unseen.map((p) => p.name).join(',')}" ${input.domain.region} QuicksightPortalStack PROJECT_CONTRIBUTOR`,
        }
      : {}),
    projects: scope.projects,
    databases,
    ...grantFixes(role, databases),
    problems: scope.problems,
    checkedAt: (input.now ?? (() => new Date()))().toISOString(),
  };
}
