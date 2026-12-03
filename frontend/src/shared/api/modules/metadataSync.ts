import type { components } from '@shared/generated/types';

import { client, unwrap } from '../typed';

export type MetadataSyncStatus = components['schemas']['MetadataSyncStatus'];
export type MetadataSyncReport = components['schemas']['MetadataSyncReport'];
export type MetadataSyncTableResult = components['schemas']['MetadataSyncTableResult'];
export type MetadataSyncConflict = components['schemas']['MetadataSyncConflict'];
export type MetadataSyncMode = components['schemas']['MetadataSyncMode'];
export type MetadataSyncResolveRequest = components['schemas']['MetadataSyncResolveRequest'];
export type MetadataSyncProjectGroup = components['schemas']['MetadataSyncProjectGroup'];
export type MetadataSyncDatabaseGroup = components['schemas']['MetadataSyncDatabaseGroup'];
export type MetadataSyncScope = components['schemas']['MetadataSyncScope'];
export type MetadataSyncAccess = components['schemas']['MetadataSyncAccess'];
export type MetadataSyncDatabaseAccess = components['schemas']['MetadataSyncDatabaseAccess'];
export type MetadataSyncCatalogue = components['schemas']['MetadataSyncCatalogue'];
export type MetadataSyncCatalogueRow = components['schemas']['MetadataSyncCatalogueRow'];
export type MetadataSyncTableDetail = components['schemas']['MetadataSyncTableDetail'];
export type MetadataSyncTableField = components['schemas']['MetadataSyncTableField'];
export type MetadataSyncRunSummary = components['schemas']['MetadataSyncRunSummary'];
export type MetadataSyncSurvivorship = components['schemas']['MetadataSyncSurvivorship'];
export type MetadataSyncColumnState = components['schemas']['MetadataSyncColumnState'];
/** One table named for a pass of picked tables. */
export interface MetadataSyncPickedTable {
  database: string;
  table: string;
}

/**
 * Metadata sync: table and column descriptions kept the same in Glue and
 * SageMaker Unified Studio. Off unless Settings turns it on.
 */
export const metadataSyncApi = {
  /** Whether it is on, and the last preview and the last run. */
  async getStatus() {
    return unwrap(
      await client.GET('/api/metadata-sync/status'),
      'Failed to fetch the metadata sync status'
    );
  },

  /** What the portal's role may do for everything in scope, checked live: membership, write access, grants. */
  async getAccess() {
    return unwrap(
      await client.GET('/api/metadata-sync/access'),
      'Failed to check the metadata sync access'
    );
  },

  /**
   * Queue a preview or a run (single-flight: a running job's id comes back
   * instead). With `tables`, of those tables only; that is refused while
   * another pass is going.
   */
  async start(mode: MetadataSyncMode, tables?: MetadataSyncPickedTable[]) {
    return unwrap(
      await client.POST('/api/metadata-sync/sync', {
        body: { mode, ...(tables ? { tables } : {}) },
      }),
      'Failed to start the metadata sync'
    );
  },

  /** Pick the text for a field two places disagree on; the next run writes it. */
  async resolve(pick: MetadataSyncResolveRequest) {
    return unwrap(
      await client.POST('/api/metadata-sync/resolve', { body: pick }),
      'Failed to settle the conflict'
    );
  },

  /** Every table of the last pass: how much of each is described, and what waits for a person. */
  async getTables() {
    return unwrap(
      await client.GET('/api/metadata-sync/tables'),
      'Failed to fetch the synced tables'
    );
  },

  /** The columns of these tables, each by the state of its description across Glue and SMUS. */
  async getColumns(tables: MetadataSyncPickedTable[]) {
    return unwrap(
      await client.POST('/api/metadata-sync/columns', { body: { tables } }),
      'Failed to read the columns'
    );
  },

  /** One table read now: what is kept, what each place shows, its conflicts and its history. */
  async getTable(database: string, table: string) {
    return unwrap(
      await client.GET('/api/metadata-sync/table', { params: { query: { database, table } } }),
      'Failed to read the table'
    );
  },

  /** Sync one table now, without waiting for the next pass. */
  async syncTable(database: string, table: string) {
    return unwrap(
      await client.POST('/api/metadata-sync/table/sync', { body: { database, table } }),
      'Failed to sync the table'
    );
  },
};
