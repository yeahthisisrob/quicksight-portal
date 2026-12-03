/**
 * MetadataSyncProcessor - runs one metadata sync job: a preview or a run
 * over every table in the SMUS snapshot, narrated into the job log, with
 * the report written for the Operations page.
 */
import { DataZoneAdapter } from '../../../adapters/aws/DataZoneAdapter';
import { GlueAdapter } from '../../../adapters/aws/GlueAdapter';
import { getMetadataSyncConfig } from '../../../shared/config/metadataSyncConfig';
import { getSmusConfig } from '../../../shared/config/smusConfig';
import { CacheService } from '../../../shared/services/cache/CacheService';
import type { JobStateService } from '../../../shared/services/jobs/JobStateService';
import { settingsStore } from '../../../shared/services/settings/SettingsStore';
import { SmusService } from '../../../shared/services/smus/SmusService';
import { logger } from '../../../shared/utils/logger';
import type { PassTable } from '../lib/scopeGroups';
import { MetadataSyncService, totalsOf } from '../services/MetadataSyncService';
import { MetadataSyncStore, type PassCheckpoint } from '../services/MetadataSyncStore';
import { resolveScope } from '../services/syncScope';
import type { CatalogueRow, SyncMode, SyncReport, TableColumns, TableResult } from '../types';

const PROGRESS = { started: 5, read: 10, done: 100 } as const;
/** Progress is written every this many tables, not after each. */
const PROGRESS_EVERY = 10;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One table to sync by itself. */
interface PickedTable {
  database: string;
  table: string;
}

/** Each passed table's columns by state, for the document a database keeps of them. */
const columnsOf = (passed: readonly PassTable[]): TableColumns[] =>
  passed.flatMap((p) =>
    p.columns ? [{ database: p.result.database, table: p.result.table, columns: p.columns }] : []
  );

/** A pass in one line, for the job and the log. */
function reportSummary(report: Pick<SyncReport, 'totals' | 'mode'>): string {
  const t = report.totals;
  const wrote = report.mode === 'preview' ? 'to write' : 'written';
  const parts = [
    plural(t.tables, 'table'),
    `${plural(t.adoptions, 'edit')} adopted`,
    `${plural(t.writes, 'field')} ${wrote}`,
  ];
  if (t.conflicts > 0) parts.push(plural(t.conflicts, 'conflict'));
  if (t.failed > 0) parts.push(`${t.failed} failed`);
  return parts.join(', ');
}

const byName = (a: CatalogueRow, b: CatalogueRow) =>
  `${a.database}.${a.table}`.localeCompare(`${b.database}.${b.table}`);

export class MetadataSyncProcessor {
  public constructor(
    private readonly jobStateService: JobStateService,
    private readonly jobId: string
  ) {}

  /** What the steward's list and the past passes read: every table as it stood, and this pass in a line. */
  private async keepCatalogue(
    store: MetadataSyncStore,
    mode: SyncMode,
    report: SyncReport,
    passed: readonly PassTable[]
  ): Promise<void> {
    await store.putCatalogue({
      version: 1,
      builtAt: report.finishedAt,
      mode,
      tables: passed.flatMap((p) => (p.row ? [p.row] : [])).sort(byName),
    });
    await store.putPlaces(passed.flatMap((p) => (p.places ? [p.places] : [])));
    await store.putColumns(columnsOf(passed));
    await store.addRun({
      ...(report.jobId ? { jobId: report.jobId } : {}),
      mode,
      startedAt: report.startedAt,
      finishedAt: report.finishedAt,
      ...(report.startedBy ? { startedBy: report.startedBy } : {}),
      totals: report.totals,
    });
  }

  /** What a pass found that a person should know of, table by table, into the job's log. */
  private async narrate(tables: readonly TableResult[]): Promise<void> {
    for (const table of tables) {
      const name = `${table.database}.${table.table}`;
      for (const side of table.sides.filter((s) => s.outcome === 'failed')) {
        await this.jobStateService.logWarn(this.jobId, `${name}: ${side.label} failed`, {
          side: side.kind,
          error: side.error,
        });
      }
      if (table.conflicts.length > 0) {
        await this.jobStateService.logWarn(this.jobId, `${name}: conflict, nothing written`, {
          fields: table.conflicts.map((c) => `${c.key} ${c.field}`),
        });
      }
    }
  }

  /**
   * A pass of picked tables only, each from the places the last full pass
   * kept for it. Their rows in the list are replaced and the pass gets its
   * line among the past ones; the last full pass's report stays as it was.
   */
  private async runPicked(
    mode: SyncMode,
    pickedId: string,
    service: MetadataSyncService,
    store: MetadataSyncStore,
    startedBy: string | undefined,
    slice: { deadlineAt?: number | null; continuation?: boolean }
  ): Promise<{ complete: boolean }> {
    const saved = slice.continuation ? await store.getCheckpoint(this.jobId) : null;
    const tables = await store.getPicked(pickedId);
    const key = (t: PickedTable) => `${t.database}.${t.table}`;
    const wanted = new Set(tables.map(key));
    const places = (await store.getAllPlaces()).filter((p) => wanted.has(key(p)));
    if (!saved) {
      const found = new Set(places.map(key));
      const unknown = tables.filter((t) => !found.has(key(t)));
      if (unknown.length > 0) {
        await this.jobStateService.logWarn(
          this.jobId,
          `${plural(unknown.length, 'table')} not in the last pass, so not synced: run a preview to find them`,
          { tables: unknown.slice(0, PROGRESS_EVERY).map(key) }
        );
      }
      await this.jobStateService.updateJobStatus(this.jobId, {
        status: 'processing',
        message: `${mode === 'preview' ? 'Reading' : 'Syncing'} ${plural(places.length, 'picked table')}`,
        progress: PROGRESS.started,
      });
    }
    const startedAt = saved?.startedAt ?? new Date().toISOString();
    const { passed, complete } = await service.passPicked({
      mode,
      places,
      deadlineAt: slice.deadlineAt ?? null,
      resume: saved?.passed,
      progress: async (done, total) => {
        if (done % PROGRESS_EVERY !== 0 && done !== total) return;
        await this.jobStateService.updateJobStatus(this.jobId, {
          message: `${mode === 'preview' ? 'Read' : 'Synced'} ${done} of ${total} tables`,
          progress:
            PROGRESS.read + Math.round(((PROGRESS.done - PROGRESS.read - 1) * done) / total),
        });
      },
    });
    if (!complete) {
      await store.putCheckpoint({
        version: 1,
        jobId: this.jobId,
        startedAt,
        snapshotAt: startedAt,
        scope: { assets: [], projects: [], problems: [] },
        passed,
      });
      await this.jobStateService.logInfo(
        this.jobId,
        `Paused before the time limit with ${passed.length} tables done; continuing`
      );
      return { complete: false };
    }
    const results = passed.map((p) => p.result);
    const totals = totalsOf(results);
    await store.putCatalogueRows(passed.flatMap((p) => (p.row ? [p.row] : [])));
    await store.updateColumns(columnsOf(passed));
    await store.addRun({
      jobId: this.jobId,
      mode,
      startedAt,
      finishedAt: new Date().toISOString(),
      ...(startedBy ? { startedBy } : {}),
      totals,
      picked: true,
    });
    await this.narrate(results);
    const summary = reportSummary({ mode, totals });
    logger.info('Metadata sync of picked tables finished', { jobId: this.jobId, mode, summary });
    await this.jobStateService.updateJobStatus(this.jobId, {
      status: 'completed',
      endTime: new Date().toISOString(),
      message: `${mode === 'preview' ? 'Read' : 'Synced'} the picked tables: ${summary}`,
      progress: PROGRESS.done,
    });
    if (saved) await store.deleteCheckpoint(this.jobId);
    await store.deletePicked(pickedId);
    return { complete: true };
  }

  /**
   * One slice of a pass. With a deadline it stops starting tables before
   * it, saves where it got to and says the pass is not complete, so the
   * worker queues the next slice; a continuation picks up from that save.
   */
  public async run(
    mode: SyncMode,
    startedBy?: string,
    slice: { deadlineAt?: number | null; continuation?: boolean } = {},
    /** The kept list of tables to pass, by its id, when only those; every table in scope otherwise. */
    pickedId?: string
  ): Promise<{ complete: boolean }> {
    // The worker has no request to warm the settings for.
    await settingsStore.load(true);
    const config = getMetadataSyncConfig();
    if (!config.enabled) {
      throw new Error(
        config.turnedOn
          ? 'Metadata sync needs SMUS configured: set the domain id in Settings first'
          : 'Metadata sync is turned off in Settings'
      );
    }
    const smus = getSmusConfig();
    const store = new MetadataSyncStore();
    const dataZone = new DataZoneAdapter(smus.region);
    const service = new MetadataSyncService(
      new GlueAdapter(smus.region),
      dataZone,
      store,
      smus.domainId,
      undefined,
      config.survivorship === 'steward' ? undefined : config.survivorship
    );
    if (pickedId) {
      return this.runPicked(mode, pickedId, service, store, startedBy, slice);
    }
    const saved = slice.continuation ? await store.getCheckpoint(this.jobId) : null;

    let checkpoint: PassCheckpoint;
    if (saved) {
      checkpoint = saved;
      await this.jobStateService.logInfo(
        this.jobId,
        `Continuing: ${saved.passed.length} tables done before`
      );
    } else {
      const snapshot = await new SmusService(CacheService.getInstance(), smus).getSnapshot();
      await this.jobStateService.updateJobStatus(this.jobId, {
        status: 'processing',
        message:
          mode === 'preview' ? 'Finding the tables to preview' : 'Finding the tables to sync',
        progress: PROGRESS.started,
      });
      const scope = await resolveScope({
        config,
        snapshot,
        dataZone,
        domainId: smus.domainId,
        note: (level, message) =>
          level === 'warn'
            ? this.jobStateService.logWarn(this.jobId, message)
            : this.jobStateService.logInfo(this.jobId, message),
      });
      checkpoint = {
        version: 1,
        jobId: this.jobId,
        startedAt: new Date().toISOString(),
        snapshotAt: snapshot?.exportedAt ?? new Date().toISOString(),
        scope,
        passed: [],
      };
    }

    const input = {
      mode,
      assets: checkpoint.scope.assets,
      snapshotAt: checkpoint.snapshotAt,
      problems: checkpoint.scope.problems,
      projects: checkpoint.scope.projects,
      jobId: this.jobId,
      startedBy,
      deadlineAt: slice.deadlineAt ?? null,
      resume: checkpoint.passed,
      progress: async (done: number, total: number) => {
        if (done % PROGRESS_EVERY !== 0 && done !== total) return;
        await this.jobStateService.updateJobStatus(this.jobId, {
          message: `Read ${done} of ${total} tables`,
          progress:
            PROGRESS.read + Math.round(((PROGRESS.done - PROGRESS.read - 1) * done) / total),
        });
      },
    };
    const { passed, complete } = await service.pass(input);
    if (!complete) {
      await store.putCheckpoint({ ...checkpoint, passed });
      await this.jobStateService.logInfo(
        this.jobId,
        `Paused before the time limit with ${passed.length} tables done; continuing`
      );
      return { complete: false };
    }
    const report = service.report(input, passed, checkpoint.startedAt);
    await store.putReport(report);
    await this.keepCatalogue(store, mode, report, passed);

    await this.narrate(report.tables);

    const summary = reportSummary(report);
    logger.info('Metadata sync finished', { jobId: this.jobId, mode, summary });
    await this.jobStateService.updateJobStatus(this.jobId, {
      status: 'completed',
      endTime: new Date().toISOString(),
      message: `${mode === 'preview' ? 'Preview' : 'Synced'}: ${summary}`,
      progress: PROGRESS.done,
    });
    if (saved) await store.deleteCheckpoint(this.jobId);
    return { complete: true };
  }
}
