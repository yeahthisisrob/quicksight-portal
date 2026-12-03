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
  ColumnState,
  RunSummary,
  SyncMode,
  SyncReport,
  TableColumns,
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
/** A database's tables, each with its columns' states: one document a database, so a question reads few. */
const columnsKey = (database: string): string =>
  `${PREFIX}/columns/${encodeURIComponent(database)}.json`;
const pickedKey = (id: string): string => `${PREFIX}/picked/${encodeURIComponent(id)}.json`;
type DatabaseColumns = Record<string, Record<string, ColumnState>>;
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

  /** Several tables' rows replaced after they were synced by themselves; the rest stay. */
  public async putCatalogueRows(rows: readonly CatalogueRow[]): Promise<void> {
    const key = (r: CatalogueRow) => `${r.database}.${r.table}`;
    const fresh = new Map(rows.map((row) => [key(row), row]));
    await this.s3.updateObject<Catalogue>(this.bucket, CATALOGUE_KEY, (catalogue) =>
      catalogue
        ? { ...catalogue, tables: catalogue.tables.map((r) => fresh.get(key(r)) ?? r) }
        : undefined
    );
  }

  /** The places of every table of the last pass. */
  public async getAllPlaces(): Promise<TablePlaces[]> {
    return (await this.read<TablePlaces[]>(PLACES_KEY)) ?? [];
  }

  /** The places of every table of the last pass, kept apart from the list: views make it large. */
  public async getPlaces(database: string, table: string): Promise<TablePlaces | null> {
    const all = await this.read<TablePlaces[]>(PLACES_KEY);
    return all?.find((p) => p.database === database && p.table === table) ?? null;
  }

  public async putPlaces(places: TablePlaces[]): Promise<void> {
    await this.s3.putObject(this.bucket, PLACES_KEY, places);
  }

  /** The columns of every table of a whole pass: each database's document written anew. */
  public async putColumns(tables: readonly TableColumns[]): Promise<void> {
    const byDatabase = new Map<string, DatabaseColumns>();
    for (const { database, table, columns } of tables) {
      const held = byDatabase.get(database) ?? {};
      held[table] = columns;
      byDatabase.set(database, held);
    }
    for (const [database, held] of byDatabase) {
      await this.s3.putObject(this.bucket, columnsKey(database), held);
    }
  }

  /** Some tables' columns replaced after they were synced by themselves; the rest stay. */
  public async updateColumns(tables: readonly TableColumns[]): Promise<void> {
    const databases = new Set(tables.map((t) => t.database));
    for (const database of databases) {
      await this.s3.updateObject<DatabaseColumns>(this.bucket, columnsKey(database), (held) => ({
        ...held,
        ...Object.fromEntries(
          tables.filter((t) => t.database === database).map((t) => [t.table, t.columns])
        ),
      }));
    }
  }

  /** The columns of these tables as the last pass over each left them; a table never passed is left out. */
  public async getColumns(
    tables: ReadonlyArray<{ database: string; table: string }>
  ): Promise<TableColumns[]> {
    const out: TableColumns[] = [];
    for (const database of new Set(tables.map((t) => t.database))) {
      const held = await this.read<DatabaseColumns>(columnsKey(database));
      if (!held) continue;
      for (const { table } of tables.filter((t) => t.database === database)) {
        const columns = held[table];
        if (columns) out.push({ database, table, columns });
      }
    }
    return out;
  }

  /** The tables a picked pass was asked for: too many to ride in the job's message. */
  public async putPicked(
    id: string,
    tables: ReadonlyArray<{ database: string; table: string }>
  ): Promise<void> {
    await this.s3.putObject(this.bucket, pickedKey(id), tables);
  }

  public async getPicked(id: string): Promise<Array<{ database: string; table: string }>> {
    return (await this.read<Array<{ database: string; table: string }>>(pickedKey(id))) ?? [];
  }

  public async deletePicked(id: string): Promise<void> {
    await this.s3.deleteObject(this.bucket, pickedKey(id));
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
