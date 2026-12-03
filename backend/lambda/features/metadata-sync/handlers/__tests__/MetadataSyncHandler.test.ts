import type { APIGatewayProxyEvent } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = { enabled: true, turnedOn: true, smusConfigured: true };
const store = {
  getReport: vi.fn(),
  getRecord: vi.fn(),
  putRecord: vi.fn(),
  putPicked: vi.fn(),
  getColumns: vi.fn(),
};
const createJob = vi.fn();
const getActiveJobs = vi.fn();

vi.mock('../../../../shared/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../../shared/auth', () => ({
  requireAuth: vi.fn(async () => ({ userId: 'u1', email: 'avery@example.com' })),
  actorLabel: () => 'avery@example.com',
}));
vi.mock('../../../../shared/config/metadataSyncConfig', () => ({
  getMetadataSyncConfig: () => config,
}));
vi.mock('../../../../shared/services/jobs/JobFactory', () => ({
  jobFactory: { createJob: (...args: unknown[]) => createJob(...args) },
}));
vi.mock('../../../../shared/services/jobs/JobStateService', () => ({
  JobStateService: class {
    public getActiveJobs = getActiveJobs;
  },
}));
vi.mock('../../services/MetadataSyncStore', () => ({
  MetadataSyncStore: class {
    public getReport = store.getReport;
    public getRecord = store.getRecord;
    public putRecord = store.putRecord;
    public putPicked = store.putPicked;
    public getColumns = store.getColumns;
  },
}));

import {
  getMetadataSyncColumns,
  getMetadataSyncStatus,
  resolveMetadataConflict,
  startMetadataSync,
} from '../MetadataSyncHandler';

const event = (body?: unknown) =>
  ({ body: body === undefined ? null : JSON.stringify(body), headers: {} }) as APIGatewayProxyEvent;
const data = (result: { body: string }) => JSON.parse(result.body);

describe('MetadataSyncHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(config, { enabled: true, turnedOn: true, smusConfigured: true });
    getActiveJobs.mockResolvedValue([]);
    createJob.mockResolvedValue({ jobId: 'metadata-sync-1', status: 'queued' });
    store.getReport.mockResolvedValue(null);
    store.getRecord.mockResolvedValue(null);
  });

  it('reads no report while the feature is turned off', async () => {
    Object.assign(config, { enabled: false, turnedOn: false });
    const result = await getMetadataSyncStatus(event());
    expect(data(result).data).toEqual({
      enabled: false,
      turnedOn: false,
      smusConfigured: true,
      lastPreview: null,
      lastRun: null,
    });
    expect(store.getReport).not.toHaveBeenCalled();
  });

  it('refuses a pass while turned off, and says SMUS is what is missing when that is why', async () => {
    Object.assign(config, { enabled: false, turnedOn: false });
    const off = await startMetadataSync(event({ mode: 'run' }));
    expect(off.statusCode).toBe(400);
    expect(off.body).toContain('turned off');

    Object.assign(config, { enabled: false, turnedOn: true, smusConfigured: false });
    const noSmus = await startMetadataSync(event({ mode: 'run' }));
    expect(noSmus.statusCode).toBe(400);
    expect(noSmus.body).toContain('SMUS');
    expect(createJob).not.toHaveBeenCalled();
  });

  it('queues a preview unless a run is asked for by name', async () => {
    await startMetadataSync(event());
    await startMetadataSync(event({ mode: 'anything' }));
    const run = await startMetadataSync(event({ mode: 'run' }));
    expect(createJob.mock.calls.map(([job]) => job.options.mode)).toEqual([
      'preview',
      'preview',
      'run',
    ]);
    expect(run.statusCode).toBe(202);
  });

  it('returns the pass already going instead of starting another', async () => {
    getActiveJobs.mockResolvedValue([{ jobId: 'metadata-sync-0', status: 'processing' }]);
    const result = await startMetadataSync(event({ mode: 'run' }));
    expect(result.statusCode).toBe(200);
    expect(data(result).data.jobId).toBe('metadata-sync-0');
    expect(createJob).not.toHaveBeenCalled();
  });

  describe('a pass of picked tables', () => {
    const tables = [{ database: 'sales', table: 'orders' }];
    afterEach(() => {
      delete process.env.METADATA_SYNC_WRITES;
    });

    it('queues a preview of only those tables', async () => {
      const result = await startMetadataSync(event({ tables }));
      expect(result.statusCode).toBe(202);
      // The list is kept beside the job, and the job carries only where.
      const options = createJob.mock.calls[0]?.[0].options;
      expect(options).toMatchObject({ mode: 'preview', pickedId: expect.any(String) });
      expect(store.putPicked).toHaveBeenCalledWith(options.pickedId, tables);
      expect(data(result).data.message).toContain('1 picked table');
    });

    it('refuses a run where writing is not deployed, and queues it where it is', async () => {
      const refused = await startMetadataSync(event({ mode: 'run', tables }));
      expect(refused.statusCode).toBe(400);
      expect(refused.body).toContain('not deployed');

      process.env.METADATA_SYNC_WRITES = 'true';
      const queued = await startMetadataSync(event({ mode: 'run', tables }));
      expect(queued.statusCode).toBe(202);
    });

    it('refuses a list that is empty, malformed or too long', async () => {
      for (const bad of [[], [{ database: 'sales' }], Array(10_001).fill(tables[0])]) {
        const result = await startMetadataSync(event({ tables: bad }));
        expect(result.statusCode).toBe(400);
      }
      expect(createJob).not.toHaveBeenCalled();
    });

    it('answers the columns of the tables asked for, and nothing while turned off', async () => {
      const columns = [{ database: 'sales', table: 'orders', columns: { order_id: 'step' } }];
      store.getColumns.mockResolvedValue(columns);
      const found = await getMetadataSyncColumns(event({ tables }));
      expect(data(found).data).toEqual({ tables: columns });
      expect(store.getColumns).toHaveBeenCalledWith(tables);

      Object.assign(config, { enabled: false, turnedOn: false });
      const off = await getMetadataSyncColumns(event({ tables }));
      expect(data(off).data).toEqual({ tables: [] });
    });

    it('does not hand back another pass as if it were this one', async () => {
      getActiveJobs.mockResolvedValue([{ jobId: 'metadata-sync-0', status: 'processing' }]);
      const result = await startMetadataSync(event({ tables }));
      expect(result.statusCode).toBe(400);
      expect(result.body).toContain('already running');
    });
  });

  it('settles a conflict into the table record, with what each place showed as its baseline', async () => {
    const result = await resolveMetadataConflict(
      event({
        database: 'sales',
        table: 'orders',
        key: 'placed_at',
        field: 'description',
        value: ' When it was placed, in UTC. ',
        sides: { glue: 'When it was placed, in UTC.', 'smus:a': 'When the customer placed it.' },
      })
    );
    expect(result.statusCode).toBe(200);
    const [record] = store.putRecord.mock.calls[0] ?? [];
    expect(record.text.placed_at.description).toMatchObject({
      value: 'When it was placed, in UTC.',
      from: 'resolved',
      by: 'avery@example.com',
    });
    expect(record.left['smus:a'].placed_at.description).toBe('When the customer placed it.');
  });

  it('refuses a pick that does not say what it is picking', async () => {
    const result = await resolveMetadataConflict(
      event({ database: 'sales', table: 'orders', key: 'placed_at', field: 'owner', value: 'x' })
    );
    expect(result.statusCode).toBe(400);
    expect(store.putRecord).not.toHaveBeenCalled();
  });
});
