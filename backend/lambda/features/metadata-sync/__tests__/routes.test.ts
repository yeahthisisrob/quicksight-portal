import { describe, expect, it, vi } from 'vitest';

vi.mock('../handlers/MetadataSyncHandler', () => ({
  getMetadataSyncStatus: vi.fn(),
  getMetadataSyncAccess: vi.fn(),
  getMetadataSyncColumns: vi.fn(),
  startMetadataSync: vi.fn(),
  resolveMetadataConflict: vi.fn(),
  getMetadataSyncTables: vi.fn(),
  getMetadataSyncTable: vi.fn(),
  syncMetadataTable: vi.fn(),
}));

import { metadataSyncRoutes } from '../index';

describe('metadataSyncRoutes', () => {
  it('exposes the status, the access check, a preview or run, and settling a conflict', () => {
    expect(metadataSyncRoutes.map((r) => `${r.method} ${String(r.path)}`)).toEqual([
      'GET /metadata-sync/status',
      'GET /metadata-sync/access',
      'GET /metadata-sync/tables',
      'POST /metadata-sync/columns',
      'GET /metadata-sync/table',
      'POST /metadata-sync/table/sync',
      'POST /metadata-sync/sync',
      'POST /metadata-sync/resolve',
    ]);
  });
});
