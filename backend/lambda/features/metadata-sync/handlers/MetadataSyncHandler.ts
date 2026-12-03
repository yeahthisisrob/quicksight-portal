import { randomUUID } from 'node:crypto';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import { DataZoneAdapter } from '../../../adapters/aws/DataZoneAdapter';
import { GlueAdapter } from '../../../adapters/aws/GlueAdapter';
import { LakeFormationAdapter } from '../../../adapters/aws/LakeFormationAdapter';
import { StsAdapter } from '../../../adapters/aws/StsAdapter';
import { actorLabel, requireAuth } from '../../../shared/auth';
import { metadataBucketName } from '../../../shared/config/metadataBucket';
import { getMetadataSyncConfig } from '../../../shared/config/metadataSyncConfig';
import { getSmusConfig } from '../../../shared/config/smusConfig';
import { STATUS_CODES } from '../../../shared/constants/httpStatusCodes';
import { ValidationError } from '../../../shared/errors/ValidationError';
import { CacheService } from '../../../shared/services/cache/CacheService';
import { roleArnFromCaller } from '../../../shared/services/datasets/athenaAccess';
import { jobFactory } from '../../../shared/services/jobs/JobFactory';
import { JobStateService } from '../../../shared/services/jobs/JobStateService';
import { settingsStore } from '../../../shared/services/settings/SettingsStore';
import { SmusService } from '../../../shared/services/smus/SmusService';
import { createResponse, errorResponse, successResponse } from '../../../shared/utils/cors';
import { logger } from '../../../shared/utils/logger';
import { placeState } from '../lib/columnStates';
import { emptyRecord, resolveConflict } from '../lib/merge';
import { checkAccess } from '../services/accessCheck';
import { MetadataSyncService, type TableSync } from '../services/MetadataSyncService';
import { MetadataSyncStore } from '../services/MetadataSyncStore';
import { resolveScope } from '../services/syncScope';
import { kindOf, SYNC_FIELDS, type SyncField, type SyncMode, TABLE_KEY } from '../types';

const NOT_ENABLED = 'Metadata sync is turned off: turn it on in Settings first';
const NEEDS_SMUS = 'Metadata sync needs SMUS configured: set the domain id in Settings first';

function failed(event: APIGatewayProxyEvent, error: any, fallback: string): APIGatewayProxyResult {
  logger.error(fallback, { error });
  return errorResponse(
    event,
    error?.statusCode || STATUS_CODES.INTERNAL_SERVER_ERROR,
    error?.message || fallback
  );
}

const snapshotOf = (smus: ReturnType<typeof getSmusConfig>) =>
  smus.enabled
    ? new SmusService(CacheService.getInstance(), smus).getSnapshot().catch(() => null)
    : Promise.resolve(null);

/**
 * What a pass covers, by name, and where each choice is set: the projects
 * picked to sync, and whether the portal's own published listings (the
 * projects its SMUS export reads; none picked means every project) come too.
 */
async function syncScope(config: ReturnType<typeof getMetadataSyncConfig>) {
  const smus = getSmusConfig();
  const snapshot = await snapshotOf(smus);
  const named = (ids: string[]) =>
    ids.map((id) => ({ id, name: snapshot?.projects.find((p) => p.id === id)?.name ?? id }));
  return {
    projects: named(config.projectIds),
    projectsFrom: settingsStore.source('metadataSync.projectIds'),
    includeListings: config.includeListings,
    survivorship: config.survivorship,
    survivorshipFrom: settingsStore.source('metadataSync.survivorship'),
    listings: named(smus.projectIds),
    listingsFrom: settingsStore.source('smus.projectIds'),
  };
}

/**
 * Whether the sync is on, what it covers, and the last preview and the last run.
 * GET /api/metadata-sync/status
 */
export async function getMetadataSyncStatus(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    const config = getMetadataSyncConfig();
    if (!config.turnedOn) {
      return successResponse(event, {
        success: true,
        data: { ...config, lastPreview: null, lastRun: null },
      });
    }
    const store = new MetadataSyncStore();
    const [lastPreview, lastRun, scope, runs] = await Promise.all([
      store.getReport('preview'),
      store.getReport('run'),
      syncScope(config),
      store.getRuns(),
    ]);
    return successResponse(event, {
      success: true,
      data: { ...config, scope, lastPreview, lastRun, runs },
    });
  } catch (error: any) {
    return failed(event, error, 'Failed to read the metadata sync status');
  }
}

/**
 * Whether the portal's role can do what the sync needs, for everything in
 * scope: project membership, the stack's write access, and per database
 * Lake Formation's DESCRIBE and ALTER, with the grant to run for the rest.
 * GET /api/metadata-sync/access
 */
export async function getMetadataSyncAccess(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    const config = getMetadataSyncConfig();
    if (!config.enabled) {
      return errorResponse(
        event,
        STATUS_CODES.BAD_REQUEST,
        config.turnedOn ? NEEDS_SMUS : NOT_ENABLED
      );
    }
    const smus = getSmusConfig();
    const [snapshot, caller] = await Promise.all([
      snapshotOf(smus),
      new StsAdapter(smus.region).getCallerIdentity(),
    ]);
    const scope = await resolveScope({
      config,
      snapshot,
      dataZone: new DataZoneAdapter(smus.region),
      domainId: smus.domainId,
    });
    const glue = new GlueAdapter(smus.region);
    const lakeFormation = new LakeFormationAdapter(smus.region);
    const report = await checkAccess({
      scope,
      role: roleArnFromCaller(caller.arn),
      writesDeployed: process.env.METADATA_SYNC_WRITES === 'true',
      domain: { id: smus.domainId, region: smus.region },
      readers: {
        listTableNames: (database, catalog) => glue.listTableNames(database, catalog),
        listGrants: (role, database, catalog) => lakeFormation.listGrants(role, database, catalog),
      },
    });
    return successResponse(event, { success: true, data: report });
  } catch (error: any) {
    return failed(event, error, 'Failed to check the metadata sync access');
  }
}

/** The most tables one picked pass takes; past it, a whole pass is the thing to run. */
const PICKED_MAX = 10_000;

/** The tables a pass is narrowed to, when the request names any. */
function pickedTables(raw: unknown): Array<{ database: string; table: string }> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ValidationError("'tables' must list at least one table");
  }
  if (raw.length > PICKED_MAX) {
    throw new ValidationError(
      `'tables' takes ${PICKED_MAX} at most: for more, run a pass over everything`
    );
  }
  return raw.map((entry) => {
    if (typeof entry?.database !== 'string' || typeof entry?.table !== 'string') {
      throw new ValidationError("each of 'tables' needs a database and a table");
    }
    return { database: entry.database, table: entry.table };
  });
}

/**
 * Queue a pass: a preview, which writes nothing, or a run. Over every table
 * in scope, or with `tables` only those, each from the places the last full
 * pass kept for it. Single-flight.
 * POST /api/metadata-sync/sync  body: { mode: 'preview' | 'run', tables?: [{ database, table }] }
 */
export async function startMetadataSync(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    const user = await requireAuth(event);
    const config = getMetadataSyncConfig();
    if (!config.enabled) {
      return errorResponse(
        event,
        STATUS_CODES.BAD_REQUEST,
        config.turnedOn ? NEEDS_SMUS : NOT_ENABLED
      );
    }
    const body = JSON.parse(event.body || '{}');
    const mode: SyncMode = body.mode === 'run' ? 'run' : 'preview';
    const tables = pickedTables(body.tables);
    if (tables && mode === 'run' && process.env.METADATA_SYNC_WRITES !== 'true') {
      return errorResponse(
        event,
        STATUS_CODES.BAD_REQUEST,
        'Writing is not deployed: the stack was deployed without it'
      );
    }

    const jobStateService = new JobStateService('metadata-sync');
    const [existing] = await jobStateService.getActiveJobs();
    if (existing && tables) {
      // The pass going is of other tables: handing its job back would say these were synced.
      return errorResponse(
        event,
        STATUS_CODES.BAD_REQUEST,
        'A metadata sync is already running: sync these tables when it finishes'
      );
    }
    if (existing) {
      return createResponse(event, STATUS_CODES.OK, {
        success: true,
        data: {
          jobId: existing.jobId,
          status: existing.status,
          message: 'A metadata sync is already running; returning the existing job.',
        },
      });
    }

    const accountId = process.env.AWS_ACCOUNT_ID || '';
    // The list is kept beside the job, not in its message: thousands of names do not fit one.
    const pickedId = tables ? randomUUID() : undefined;
    if (tables && pickedId) {
      await new MetadataSyncStore().putPicked(pickedId, tables);
    }
    const result = await jobFactory.createJob({
      jobType: 'metadata-sync',
      accountId,
      bucketName: metadataBucketName(accountId),
      userId: user.userId,
      startedBy: actorLabel(user),
      options: { mode, startedBy: actorLabel(user), ...(pickedId ? { pickedId } : {}) },
    });
    return createResponse(event, STATUS_CODES.ACCEPTED, {
      success: true,
      data: {
        jobId: result.jobId,
        status: result.status,
        message: tables
          ? `${mode === 'run' ? 'Sync' : 'Preview'} of ${tables.length} picked table${tables.length === 1 ? '' : 's'} queued`
          : mode === 'run'
            ? 'Metadata sync queued'
            : 'Metadata sync preview queued',
      },
    });
  } catch (error: any) {
    return failed(event, error, 'Failed to queue the metadata sync');
  }
}

interface ResolveBody {
  database: string;
  table: string;
  key: string;
  field: SyncField;
  value: string;
  sides: Record<string, string>;
}

function parseResolve(raw: string | null): ResolveBody {
  const body = JSON.parse(raw || '{}');
  for (const name of ['database', 'table', 'key', 'value'] as const) {
    if (typeof body[name] !== 'string' || !body[name].trim()) {
      throw new ValidationError(`'${name}' is required`);
    }
  }
  if (!SYNC_FIELDS.includes(body.field)) {
    throw new ValidationError(`'field' must be one of ${SYNC_FIELDS.join(', ')}`);
  }
  const sides = body.sides;
  if (
    !sides ||
    typeof sides !== 'object' ||
    Array.isArray(sides) ||
    Object.values(sides).some((v) => typeof v !== 'string')
  ) {
    throw new ValidationError("'sides' must say what each place showed when you picked");
  }
  return {
    database: body.database,
    table: body.table,
    key: body.key,
    field: body.field,
    value: body.value.trim(),
    sides,
  };
}

/**
 * Settle a conflict: the picked text becomes the table's, and the next run
 * copies it over what each place showed. Writes only the table's record.
 * POST /api/metadata-sync/resolve
 */
export async function resolveMetadataConflict(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    const user = await requireAuth(event);
    if (!getMetadataSyncConfig().turnedOn) {
      return errorResponse(event, STATUS_CODES.BAD_REQUEST, NOT_ENABLED);
    }
    const pick = parseResolve(event.body);
    const store = new MetadataSyncStore();
    const now = new Date().toISOString();
    const current =
      (await store.getRecord(pick.database, pick.table)) ??
      emptyRecord(pick.database, pick.table, now);
    const record = resolveConflict(current, { ...pick, by: actorLabel(user) }, now);
    await store.putRecord(record);
    return successResponse(event, {
      success: true,
      data: { database: pick.database, table: pick.table, key: pick.key, field: pick.field },
    });
  } catch (error: any) {
    return failed(event, error, 'Failed to settle the conflict');
  }
}

const WRITES_DEPLOYED = () => process.env.METADATA_SYNC_WRITES === 'true';

/**
 * Every table of the last pass as it stood: how much of each is described,
 * and what is waiting for a person. The list a steward works from.
 * GET /api/metadata-sync/tables
 */
export async function getMetadataSyncTables(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    const config = getMetadataSyncConfig();
    const smus = getSmusConfig();
    // Turned off, there is nothing to list: the same answer as before the first pass.
    const [catalogue, snapshot] = config.turnedOn
      ? await Promise.all([new MetadataSyncStore().getCatalogue(), snapshotOf(smus)])
      : [null, null];
    const used = new Set(catalogue?.tables.map((t) => t.projectId));
    return successResponse(event, {
      success: true,
      data: {
        builtAt: catalogue?.builtAt ?? null,
        mode: catalogue?.mode ?? null,
        survivorship: config.survivorship,
        writes: WRITES_DEPLOYED(),
        projects: (snapshot?.projects ?? [])
          .filter((p) => used.has(p.id))
          .map((p) => ({ id: p.id, name: p.name })),
        tables: catalogue?.tables ?? [],
      },
    });
  } catch (error: any) {
    return failed(event, error, 'Failed to read the synced tables');
  }
}

function tableOf(source: Record<string, unknown> | null | undefined) {
  const database = typeof source?.database === 'string' ? source.database.trim() : '';
  const table = typeof source?.table === 'string' ? source.table.trim() : '';
  if (!database || !table) {
    throw new ValidationError("'database' and 'table' are required");
  }
  return { database, table };
}

/**
 * Each field of the table that says anything anywhere: what is kept, what
 * each place shows, and how each place stands against the kept text, told
 * the way the sync tells it (Glue's cut of a long text is the same text).
 */
function fieldsOf(synced: TableSync) {
  const { record, shown } = synced;
  const keys = new Set<string>(Object.keys(record.text));
  for (const side of Object.values(shown)) for (const key of Object.keys(side)) keys.add(key);
  const stateOf = (side: string, key: string, field: SyncField) =>
    placeState(synced, side, key, field);
  return [...keys]
    .sort((a, b) => (a === TABLE_KEY ? -1 : b === TABLE_KEY ? 1 : a.localeCompare(b)))
    .map((key) => {
      const kept = record.text[key] ?? {};
      const shows = (field: SyncField) =>
        Object.fromEntries(
          Object.entries(shown).flatMap(([side, s]) =>
            s[key]?.[field] ? [[side, s[key][field] as string]] : []
          )
        );
      const states = (field: SyncField) =>
        Object.fromEntries(Object.keys(shown).map((side) => [side, stateOf(side, key, field)]));
      return {
        key,
        ...(kept.description ? { description: kept.description } : {}),
        ...(kept.businessName ? { businessName: kept.businessName } : {}),
        shown: { description: shows('description'), businessName: shows('businessName') },
        state: { description: states('description'), businessName: states('businessName') },
      };
    });
}

async function oneTable(event: APIGatewayProxyEvent, mode: SyncMode, from: Record<string, any>) {
  const config = getMetadataSyncConfig();
  if (!config.enabled) {
    throw new ValidationError(config.turnedOn ? NEEDS_SMUS : NOT_ENABLED);
  }
  if (mode === 'run' && !WRITES_DEPLOYED()) {
    throw new ValidationError('Writing is not deployed: the stack was deployed without it');
  }
  const { database, table } = tableOf(from);
  const store = new MetadataSyncStore();
  const places = await store.getPlaces(database, table);
  if (!places) {
    throw new ValidationError(
      `${database}.${table} was not in the last pass: run a preview to find it`
    );
  }
  const smus = getSmusConfig();
  const service = new MetadataSyncService(
    new GlueAdapter(smus.region),
    new DataZoneAdapter(smus.region),
    store,
    smus.domainId,
    undefined,
    config.survivorship === 'steward' ? undefined : config.survivorship
  );
  const synced = await service.syncOne(places, mode);
  if (mode === 'run') {
    await store.putCatalogueRow(synced.row);
    await store.updateColumns([{ database, table, columns: synced.columns }]);
  }
  return successResponse(event, {
    success: true,
    data: {
      row: synced.row,
      result: synced.result,
      places: synced.result.sides.map((s) => ({
        side: s.side,
        kind: kindOf(s.side),
        label: s.label,
        read: s.side in synced.shown,
      })),
      fields: fieldsOf(synced),
      history: synced.record.history,
      writes: WRITES_DEPLOYED(),
    },
  });
}

/**
 * The columns of the tables asked for, each by the state of its
 * description across Glue and SMUS, as the last pass over the table left
 * it. A table no pass has read is left out.
 * POST /api/metadata-sync/columns  body: { tables: [{ database, table }] }
 */
export async function getMetadataSyncColumns(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    const tables = pickedTables(JSON.parse(event.body || '{}').tables) ?? [];
    const found = getMetadataSyncConfig().turnedOn
      ? await new MetadataSyncStore().getColumns(tables)
      : [];
    return successResponse(event, { success: true, data: { tables: found } });
  } catch (error: any) {
    return failed(event, error, 'Failed to read the columns');
  }
}

/**
 * One table read now: what the portal keeps for each field and where it
 * came from, what each place shows, what waits for a person, and its
 * history. Writes nothing.
 * GET /api/metadata-sync/table?database=&table=
 */
export async function getMetadataSyncTable(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    return await oneTable(event, 'preview', event.queryStringParameters ?? {});
  } catch (error: any) {
    return failed(event, error, 'Failed to read the table');
  }
}

/**
 * One table synced now, without waiting for the next pass: what a steward
 * presses after settling its conflicts.
 * POST /api/metadata-sync/table/sync  body: { database, table }
 */
export async function syncMetadataTable(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    await requireAuth(event);
    return await oneTable(event, 'run', JSON.parse(event.body || '{}'));
  } catch (error: any) {
    return failed(event, error, 'Failed to sync the table');
  }
}
