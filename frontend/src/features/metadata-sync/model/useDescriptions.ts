/**
 * useDescriptions - the steward's list of every synced table, one table
 * read now, a conflict settled and the table synced straight after.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';

import { getApiErrorMessage } from '@/shared/api';
import { jobsApi } from '@/shared/api/modules/jobs';
import {
  type MetadataSyncColumnState,
  type MetadataSyncMode,
  type MetadataSyncPickedTable,
  type MetadataSyncResolveRequest,
  metadataSyncApi,
} from '@/shared/api/modules/metadataSync';

const TABLES_KEY = ['metadata-sync', 'tables'] as const;
const tableKey = (database: string, table: string) =>
  ['metadata-sync', 'table', database, table] as const;

/** A pass of a thousand tables takes minutes, in slices; the wait outlasts it. */
const PICKED_TIMEOUT_MS = 3_600_000;
/** The most tables one picked pass takes, as the API has it. */
export const PICKED_MAX = 10_000;

/**
 * Sync (or read again) a picked set of tables as one job, wait for it, and
 * read the list again. Says what the job said when it ends.
 */
export function usePickedSync() {
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: async (ask: { mode: MetadataSyncMode; tables: MetadataSyncPickedTable[] }) => {
      const queued = await metadataSyncApi.start(ask.mode, ask.tables);
      const job = await jobsApi.awaitJob(queued.jobId, { timeoutMs: PICKED_TIMEOUT_MS });
      if (job.status !== 'completed') {
        throw new Error(job.error || job.message || 'The sync failed');
      }
      return job;
    },
    onSuccess: (job) => {
      enqueueSnackbar(job.message || 'Synced', { variant: 'success' });
    },
    onError: (error) =>
      enqueueSnackbar(getApiErrorMessage(error, 'Failed to sync the tables'), {
        variant: 'error',
      }),
    // Whatever happened, some tables may have been written: read them all again.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['metadata-sync'] }),
  });
}

/**
 * The columns of some synced tables, each by the state of its description,
 * keyed by `database.table`. Asked for only once there are tables to ask of.
 */
export function useColumnStates(tables: readonly MetadataSyncPickedTable[]) {
  const names = tables.map((t) => `${t.database}.${t.table}`).sort();
  return useQuery({
    queryKey: ['metadata-sync', 'columns', names],
    enabled: tables.length > 0,
    queryFn: async () => {
      const found = new Map<string, Record<string, MetadataSyncColumnState>>();
      for (let at = 0; at < tables.length; at += PICKED_MAX) {
        const page = await metadataSyncApi.getColumns(tables.slice(at, at + PICKED_MAX));
        for (const table of page.tables) {
          found.set(`${table.database}.${table.table}`, table.columns);
        }
      }
      return found;
    },
  });
}

export function useDescriptions() {
  return useQuery({ queryKey: TABLES_KEY, queryFn: () => metadataSyncApi.getTables() });
}

/** One table, read from Glue and SMUS when it is opened; picks and syncs read it again. */
export function useTableDetail(database: string, table: string) {
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  const key = tableKey(database, table);

  const detail = useQuery({
    queryKey: key,
    queryFn: () => metadataSyncApi.getTable(database, table),
    retry: false,
  });

  const sync = useMutation({
    mutationFn: () => metadataSyncApi.syncTable(database, table),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      void queryClient.invalidateQueries({ queryKey: TABLES_KEY });
      const failed = data.result.sides.filter((s) => s.outcome === 'failed').length;
      enqueueSnackbar(
        failed > 0
          ? `${database}.${table}: ${failed} place${failed === 1 ? '' : 's'} failed`
          : `${database}.${table} is in step`,
        { variant: failed > 0 ? 'warning' : 'success' }
      );
    },
    onError: (error) =>
      enqueueSnackbar(getApiErrorMessage(error, 'Failed to sync the table'), { variant: 'error' }),
  });

  /** Settle a conflict; where the stack may write, the table is synced at once so the pick lands. */
  const pick = useMutation({
    mutationFn: async (choice: MetadataSyncResolveRequest) => {
      await metadataSyncApi.resolve(choice);
      if (detail.data?.writes) {
        await sync.mutateAsync();
      } else {
        await queryClient.invalidateQueries({ queryKey: key });
      }
    },
    onError: (error) =>
      enqueueSnackbar(getApiErrorMessage(error, 'Failed to settle the conflict'), {
        variant: 'error',
      }),
  });

  return { detail, sync, pick };
}
