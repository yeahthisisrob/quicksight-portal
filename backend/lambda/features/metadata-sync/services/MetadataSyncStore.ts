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
import type { SyncMode, SyncReport, TableRecord } from '../types';
import type { ResolvedScope } from './syncScope';

const PREFIX = 'metadata-sync';

const tableRecordKey = (database: string, table: string): string =>
  `${PREFIX}/tables/${encodeURIComponent(database)}/${encodeURIComponent(table)}.json`;
const reportKey = (mode: SyncMode): string => `${PREFIX}/reports/latest-${mode}.json`;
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
