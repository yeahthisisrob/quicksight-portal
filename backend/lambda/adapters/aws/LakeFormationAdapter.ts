/**
 * LakeFormationAdapter - what Lake Formation has granted a principal on one
 * database and its tables. Read only: the portal never grants, a data lake
 * admin does. Lake Formation shows a caller only the permissions it holds
 * itself, which is exactly what the portal asks about: its own role.
 */
import { LakeFormationClient, ListPermissionsCommand } from '@aws-sdk/client-lakeformation';

import { ADAPTIVE_RETRY } from './retry';

/** One grant: on the database itself, on every table (`*`), or on one table. */
export interface LakeFormationGrant {
  on: 'database' | 'all-tables' | 'table';
  /** The table's name when `on` is `table`. */
  table?: string;
  permissions: string[];
}

export class LakeFormationAdapter {
  private readonly client: LakeFormationClient;

  public constructor(region: string) {
    this.client = new LakeFormationClient({ region, ...ADAPTIVE_RETRY });
  }

  /** Every grant the principal holds on the database and the tables in it. */
  public async listGrants(
    principalArn: string,
    database: string,
    catalogId?: string
  ): Promise<LakeFormationGrant[]> {
    const grants: LakeFormationGrant[] = [];
    let nextToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListPermissionsCommand({
          ...(catalogId ? { CatalogId: catalogId } : {}),
          Principal: { DataLakePrincipalIdentifier: principalArn },
          Resource: {
            Database: { Name: database, ...(catalogId ? { CatalogId: catalogId } : {}) },
          },
          IncludeRelated: 'TRUE',
          NextToken: nextToken,
        })
      );
      for (const entry of page.PrincipalResourcePermissions ?? []) {
        const permissions = entry.Permissions ?? [];
        const table = entry.Resource?.Table;
        // A grant on some columns of a table is not a grant on its metadata.
        const columns = entry.Resource?.TableWithColumns;
        if (table?.TableWildcard) {
          grants.push({ on: 'all-tables', permissions });
        } else if (table?.Name) {
          grants.push({ on: 'table', table: table.Name, permissions });
        } else if (columns?.Name) {
        } else if (entry.Resource?.Database) {
          grants.push({ on: 'database', permissions });
        }
      }
      nextToken = page.NextToken;
    } while (nextToken);
    return grants;
  }
}
