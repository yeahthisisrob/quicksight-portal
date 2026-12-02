/**
 * useDescriptions - the steward's list of every synced table, one table
 * read now, a conflict settled and the table synced straight after.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';

import { getApiErrorMessage } from '@/shared/api';
import {
  type MetadataSyncResolveRequest,
  metadataSyncApi,
} from '@/shared/api/modules/metadataSync';

const TABLES_KEY = ['metadata-sync', 'tables'] as const;
const tableKey = (database: string, table: string) =>
  ['metadata-sync', 'table', database, table] as const;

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
