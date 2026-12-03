import type { RouteHandler } from '../../api/types';
import {
  getMetadataSyncAccess,
  getMetadataSyncColumns,
  getMetadataSyncStatus,
  getMetadataSyncTable,
  getMetadataSyncTables,
  resolveMetadataConflict,
  startMetadataSync,
  syncMetadataTable,
} from './handlers/MetadataSyncHandler';

export const metadataSyncRoutes: RouteHandler[] = [
  {
    path: '/metadata-sync/status',
    method: 'GET',
    handler: getMetadataSyncStatus,
  },
  {
    path: '/metadata-sync/access',
    method: 'GET',
    handler: getMetadataSyncAccess,
  },
  {
    path: '/metadata-sync/tables',
    method: 'GET',
    handler: getMetadataSyncTables,
  },
  {
    path: '/metadata-sync/columns',
    method: 'POST',
    handler: getMetadataSyncColumns,
  },
  {
    path: '/metadata-sync/table',
    method: 'GET',
    handler: getMetadataSyncTable,
  },
  {
    path: '/metadata-sync/table/sync',
    method: 'POST',
    handler: syncMetadataTable,
  },
  {
    path: '/metadata-sync/sync',
    method: 'POST',
    handler: startMetadataSync,
  },
  {
    path: '/metadata-sync/resolve',
    method: 'POST',
    handler: resolveMetadataConflict,
  },
];
