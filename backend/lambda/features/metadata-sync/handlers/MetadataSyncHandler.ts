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
import { emptyRecord, resolveConflict } from '../lib/merge';
import { checkAccess } from '../services/accessCheck';
import { MetadataSyncStore } from '../services/MetadataSyncStore';
import { resolveScope } from '../services/syncScope';
import { SYNC_FIELDS, type SyncField, type SyncMode } from '../types';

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
    const [lastPreview, lastRun, scope] = await Promise.all([
      store.getReport('preview'),
      store.getReport('run'),
      syncScope(config),
    ]);
    return successResponse(event, {
      success: true,
      data: { ...config, scope, lastPreview, lastRun },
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

/**
 * Queue a pass: a preview, which writes nothing, or a run. Single-flight.
 * POST /api/metadata-sync/sync  body: { mode: 'preview' | 'run' }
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

    const jobStateService = new JobStateService('metadata-sync');
    const [existing] = await jobStateService.getActiveJobs();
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
    const result = await jobFactory.createJob({
      jobType: 'metadata-sync',
      accountId,
      bucketName: metadataBucketName(accountId),
      userId: user.userId,
      startedBy: actorLabel(user),
      options: { mode, startedBy: actorLabel(user) },
    });
    return createResponse(event, STATUS_CODES.ACCEPTED, {
      success: true,
      data: {
        jobId: result.jobId,
        status: result.status,
        message: mode === 'run' ? 'Metadata sync queued' : 'Metadata sync preview queued',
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
