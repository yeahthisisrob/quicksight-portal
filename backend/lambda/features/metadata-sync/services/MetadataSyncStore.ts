/**
 * Where the metadata sync keeps what it knows, in the portal's bucket: one
 * record per table (the kept text, each place's baseline, a short history)
 * and the report of the last preview and the last run. The records are the
 * source of truth for the text; this store is their only writer.
 */
import { metadataBucketName } from '../../../shared/config/metadataBucket';
import { STATUS_CODES } from '../../../shared/constants/httpStatusCodes';
import { S3Service } from '../../../shared/services/aws/S3Service';
import type { PassTable } from '../lib/scopeGroups';
import type {
  Catalogue,
  CatalogueRow,
  RunSummary,
  SyncMode,
  SyncReport,
  TablePlaces,
  TableRecord,
} from '../types';
import type { ResolvedScope } from './syncScope';

const PREFIX = 'metadata-sync';

const tableRecordKey = (database: string, table: string): string =>
  `${PREFIX}/tables/${encodeURIComponent(database)}/${encodeURIComponent(table)}.json`;
const reportKey = (mode: SyncMode): string => `${PREFIX}/reports/latest-${mode}.json`;
const CATALOGUE_KEY = `${PREFIX}/catalogue.json`;
const PLACES_KEY = `${PREFIX}/places.json`;
const RUNS_KEY = `${PREFIX}/reports/runs.json`;
/** How many past passes are remembered. */
const RUNS_MAX = 50;
const checkpointKey = (jobId: string): string =>
  `${PREFIX}/checkpoints/${encodeURIComponent(jobId)}.json`;

/**
 * Where a pass stopped before the worker's time ran out: the scope it
 * resolved, so the next slice does not look it up again, and every table
 * done so far. Kept until the pass finishes.
 */
export interface PassCheckpoint {
  version: 1;
  jobId: string;
  startedAt: string;
  snapshotAt: string;
  scope: ResolvedScope;
  passed: PassTable[];
}

const isMissing = (error: any): boolean =>
  error?.name === 'NoSuchKey' ||
  error?.name === 'NotFound' ||
  error?.$metadata?.httpStatusCode === STATUS_CODES.NOT_FOUND;

/** The reads and writes a pass needs, so a test can stand in for the bucket. */
export interface SyncRecords {
  getRecord(database: string, table: string): Promise<TableRecord | null>;
  putRecord(record: TableRecord): Promise<void>;
}

export class MetadataSyncStore implements SyncRecords {
  private readonly s3: S3Service;
  private readonly bucket: string;

  public constructor(accountId = process.env.AWS_ACCOUNT_ID || '', s3?: S3Service) {
    this.s3 = s3 ?? new S3Service(accountId);
    this.bucket = metadataBucketName(accountId);
  }

  public getRecord(database: string, table: string): Promise<TableRecord | null> {
    return this.read<TableRecord>(tableRecordKey(database, table));
  }

  public async putRecord(record: TableRecord): Promise<void> {
    await this.s3.putObject(this.bucket, tableRecordKey(record.database, record.table), record);
  }

  public getReport(mode: SyncMode): Promise<SyncReport | null> {
    return this.read<SyncReport>(reportKey(mode));
  }

  public async putReport(report: SyncReport): Promise<void> {
    await this.s3.putObject(this.bucket, reportKey(report.mode), report);
  }

  /** Every table of the last pass, as it stood; null before the first pass that kept one. */
  public getCatalogue(): Promise<Catalogue | null> {
    return this.read<Catalogue>(CATALOGUE_KEY);
  }

  public async putCatalogue(catalogue: Catalogue): Promise<void> {
    await this.s3.putObject(this.bucket, CATALOGUE_KEY, catalogue);
  }

  /** One table's row replaced after it was synced by itself; the rest stay as the pass left them. */
  public async putCatalogueRow(row: CatalogueRow): Promise<void> {
    const same = (r: CatalogueRow) => r.database === row.database && r.table === row.table;
    await this.s3.updateObject<Catalogue>(this.bucket, CATALOGUE_KEY, (catalogue) =>
      catalogue
        ? { ...catalogue, tables: catalogue.tables.map((r) => (same(r) ? row : r)) }
        : undefined
    );
  }

  /** The places of every table of the last pass, kept apart from the list: views make it large. */
  public async getPlaces(database: string, table: string): Promise<TablePlaces | null> {
    const all = await this.read<TablePlaces[]>(PLACES_KEY);
    return all?.find((p) => p.database === database && p.table === table) ?? null;
  }

  public async putPlaces(places: TablePlaces[]): Promise<void> {
    await this.s3.putObject(this.bucket, PLACES_KEY, places);
  }

  /** Past passes, newest first. */
  public async getRuns(): Promise<RunSummary[]> {
    return (await this.read<RunSummary[]>(RUNS_KEY)) ?? [];
  }

  public async addRun(run: RunSummary): Promise<void> {
    await this.s3.updateObject<RunSummary[]>(this.bucket, RUNS_KEY, (runs) =>
      [run, ...(runs ?? [])].slice(0, RUNS_MAX)
    );
  }

  public getCheckpoint(jobId: string): Promise<PassCheckpoint | null> {
    return this.read<PassCheckpoint>(checkpointKey(jobId));
  }

  public async putCheckpoint(checkpoint: PassCheckpoint): Promise<void> {
    await this.s3.putObject(this.bucket, checkpointKey(checkpoint.jobId), checkpoint);
  }

  public async deleteCheckpoint(jobId: string): Promise<void> {
    await this.s3.deleteObject(this.bucket, checkpointKey(jobId));
  }

  private async read<T>(key: string): Promise<T | null> {
    try {
      return await this.s3.getObject<T>(this.bucket, key);
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }
}
