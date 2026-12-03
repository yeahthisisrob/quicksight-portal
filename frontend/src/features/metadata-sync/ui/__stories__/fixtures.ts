/**
 * API stubs for the metadata sync stories: the card in every state, a pass
 * that advances on each poll, and a conflict that can be settled. The
 * account is made up.
 */
import type { MockRoute } from '../../../../../.storybook/mocks/api';
import type { JobMetadata } from '../../../../shared/api/modules/jobs';
import type {
  MetadataSyncAccess,
  MetadataSyncCatalogue,
  MetadataSyncCatalogueRow,
  MetadataSyncDatabaseGroup,
  MetadataSyncProjectGroup,
  MetadataSyncReport,
  MetadataSyncStatus,
  MetadataSyncTableDetail,
} from '../../../../shared/api/modules/metadataSync';

const HOUR_MS = 60 * 60 * 1000;
const POLLS_TO_FINISH = 3;
const PROGRESS_STEP = 34;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString();
const ASSET = 'smus:asset-orders';

const db = (database: string, tables: number, inStep = tables): MetadataSyncDatabaseGroup => ({
  database,
  tables,
  inStep,
  writes: 0,
  tableWrites: 0,
  conflicts: 0,
  failed: 0,
});

/** Two picked producers (one the role cannot see into) and a project with published listings. */
const groups = (dirty: boolean): MetadataSyncProjectGroup[] => [
  {
    projectId: 'proj-pipeline',
    name: 'Sales data',
    picked: true,
    assets: 31,
    tables: 30,
    views: 3,
    databases: [
      db('raw_sales', 12),
      dirty
        ? { ...db('stg_sales', 10, 8), writes: 4, tableWrites: 1, conflicts: 1 }
        : db('stg_sales', 10),
      db('sales_mart', 8),
    ],
  },
  {
    projectId: 'proj-finance',
    name: 'Finance data',
    picked: true,
    assets: 0,
    tables: 0,
    views: 0,
    databases: [],
  },
  {
    projectId: 'proj-analytics',
    name: 'Analytics',
    picked: false,
    assets: 12,
    tables: 12,
    views: 0,
    databases: [db('published_prod', 9), db('sandbox', 3)],
  },
];

const PREVIEW: MetadataSyncReport = {
  version: 1,
  mode: 'preview',
  jobId: 'metadata-sync-1',
  startedBy: 'avery@example.com',
  startedAt: ago(1),
  finishedAt: ago(1),
  snapshotAt: ago(3),
  totals: { tables: 42, adoptions: 2, conflicts: 1, writes: 4, failed: 0 },
  groups: groups(true),
  tables: [
    {
      database: 'stg_sales',
      table: 'orders',
      projectId: 'proj-pipeline',
      adoptions: [
        {
          key: 'order_id',
          field: 'description',
          value: 'The order, unique across every channel.',
          from: 'glue',
        },
        {
          key: '#table',
          field: 'description',
          value: 'One row per order, as it stood when it shipped.',
          from: ASSET,
          replaced: 'Orders.',
        },
      ],
      conflicts: [
        {
          key: 'placed_at',
          field: 'description',
          kept: 'When the order was placed.',
          sides: {
            glue: 'When the order was placed, in UTC.',
            [ASSET]: 'When the customer placed the order, in the store’s time zone.',
          },
        },
      ],
      sides: [
        {
          side: 'glue',
          kind: 'glue',
          label: 'stg_sales.orders',
          outcome: 'would-write',
          writes: [
            {
              key: '#table',
              field: 'description',
              value: 'One row per order, as it stood when it shipped.',
              was: 'Orders.',
            },
          ],
        },
        {
          side: ASSET,
          kind: 'smus',
          label: 'Orders',
          outcome: 'would-write',
          writes: [
            {
              key: 'order_id',
              field: 'description',
              value: 'The order, unique across every channel.',
            },
          ],
        },
        {
          side: 'smus:asset-orders-view',
          kind: 'smus',
          label: 'Orders (view published.orders)',
          outcome: 'would-write',
          writes: [
            {
              key: 'order_id',
              field: 'description',
              value: 'The order, unique across every channel.',
            },
            {
              key: '#table',
              field: 'description',
              value: 'One row per order, as it stood when it shipped.',
            },
          ],
        },
      ],
    },
    {
      database: 'stg_sales',
      table: 'customers',
      projectId: 'proj-pipeline',
      adoptions: [],
      conflicts: [],
      sides: [
        {
          side: 'glue',
          kind: 'glue',
          label: 'stg_sales.customers',
          outcome: 'would-write',
          writes: [
            { key: 'customer_id', field: 'description', value: 'The customer.' },
            { key: 'region', field: 'description', value: 'Where the customer is billed.' },
          ],
        },
        {
          side: 'smus:asset-customers',
          kind: 'smus',
          label: 'Customers',
          outcome: 'unchanged',
          writes: [],
        },
      ],
    },
  ],
};

const RUN_CLEAN: MetadataSyncReport = {
  version: 1,
  mode: 'run',
  jobId: 'metadata-sync-2',
  startedBy: 'schedule',
  startedAt: ago(5),
  finishedAt: ago(5),
  snapshotAt: ago(6),
  totals: { tables: 42, adoptions: 0, conflicts: 0, writes: 0, failed: 0 },
  groups: groups(false),
  tables: [],
};

const LF_REFUSAL =
  'AccessDeniedException: Insufficient Lake Formation permission(s): Required Describe on';
const IAM_REFUSAL =
  'User: arn:aws:sts::123456789012:assumed-role/Portal-LambdaExecutionRole/worker is not authorized to perform: datazone:CreateAssetRevision on resource: arn:aws:datazone:us-east-1:123456789012:domain/dzd_example because no identity-based policy allows the datazone:CreateAssetRevision action';
const REFUSED_TABLES = [
  'customers',
  'orders',
  'order_lines',
  'returns',
  'shipments',
  'stores',
  'suppliers',
  'targets',
];

/** A deployment whose grants are not finished: every table refused, for two reasons. */
const RUN_REFUSED: MetadataSyncReport = {
  ...RUN_CLEAN,
  finishedAt: ago(0.2),
  totals: { tables: 42, adoptions: 0, conflicts: 0, writes: 0, failed: REFUSED_TABLES.length * 2 },
  problems: [
    'The assets of project Pipeline could not be listed: AccessDeniedException: User is not permitted to perform operation: Search',
  ],
  tables: REFUSED_TABLES.map((table) => ({
    database: 'stg_sales',
    table,
    adoptions: [],
    conflicts: [],
    sides: [
      {
        side: 'glue',
        kind: 'glue' as const,
        label: `stg_sales.${table}`,
        outcome: 'failed' as const,
        writes: [],
        error: `${LF_REFUSAL} ${table}`,
      },
      {
        side: `smus:asset-${table}`,
        kind: 'smus' as const,
        label: table,
        outcome: 'failed' as const,
        writes: [],
        error: IAM_REFUSAL,
      },
    ],
  })),
};

const ON = {
  enabled: true,
  turnedOn: true,
  smusConfigured: true,
  projectIds: ['proj-pipeline', 'proj-finance'],
  scope: {
    projects: [
      { id: 'proj-pipeline', name: 'Sales data' },
      { id: 'proj-finance', name: 'Finance data' },
    ],
    projectsFrom: 'stored' as const,
    includeListings: true,
    listings: [{ id: 'proj-analytics', name: 'Analytics' }],
    listingsFrom: 'stored' as const,
    survivorship: 'steward' as const,
    survivorshipFrom: 'default' as const,
  },
  runs: [
    {
      mode: 'preview' as const,
      startedAt: ago(2),
      finishedAt: ago(2),
      startedBy: 'dana@example.com',
      totals: { tables: 42, adoptions: 2, conflicts: 1, writes: 4, failed: 0 },
    },
    {
      mode: 'run' as const,
      startedAt: ago(26),
      finishedAt: ago(26),
      totals: { tables: 42, adoptions: 5, conflicts: 0, writes: 11, failed: 0 },
    },
    {
      mode: 'run' as const,
      startedAt: ago(50),
      finishedAt: ago(50),
      startedBy: 'dana@example.com',
      totals: { tables: 40, adoptions: 31, conflicts: 3, writes: 212, failed: 2 },
    },
  ],
};

const ROLE = 'arn:aws:iam::111122223333:role/QuicksightPortalStack-LambdaRole';
const dbAccess = (
  database: string,
  projects: string[],
  tables: number,
  read: MetadataSyncAccess['databases'][number]['read'],
  write: MetadataSyncAccess['databases'][number]['write'],
  missing: string[] = []
) => ({ database, projects, tables, read, write, missing });

/** One picked project the role is not a member of, one database granted to query but not to write. */
const ACCESS_NEEDS_WORK: MetadataSyncAccess = {
  role: ROLE,
  writesDeployed: true,
  projects: [
    { projectId: 'proj-pipeline', name: 'Sales data', picked: true, assets: 30 },
    { projectId: 'proj-finance', name: 'Finance data', picked: true, assets: 0 },
    { projectId: 'proj-analytics', name: 'Analytics', picked: false, assets: 12 },
  ],
  databases: [
    dbAccess('published_prod', ['Analytics'], 12, 'yes', 'iam'),
    dbAccess('raw_sales', ['Sales data'], 12, 'yes', 'yes'),
    dbAccess('sales_mart', ['Sales data'], 8, 'yes', 'yes'),
    dbAccess('stg_sales', ['Sales data'], 10, 'yes', 'no', ['customers', 'orders', 'returns']),
  ],
  commands: ['just metadata-sync-grant "stg_sales"'],
  seatCommand:
    'just smus-grant dzd_example "Finance data" us-east-1 QuicksightPortalStack PROJECT_CONTRIBUTOR',
  awsCli: [
    `aws lakeformation grant-permissions --principal DataLakePrincipalIdentifier=${ROLE} --permissions DESCRIBE --resource '{"Database":{"Name":"stg_sales"}}'`,
    `aws lakeformation grant-permissions --principal DataLakePrincipalIdentifier=${ROLE} --permissions DESCRIBE ALTER --resource '{"Table":{"DatabaseName":"stg_sales","TableWildcard":{}}}'`,
  ],
  problems: [],
  checkedAt: ago(0),
};

export const ACCESS_READY: MetadataSyncAccess = {
  ...ACCESS_NEEDS_WORK,
  projects: ACCESS_NEEDS_WORK.projects.map((p) => ({ ...p, assets: p.assets || 4 })),
  databases: ACCESS_NEEDS_WORK.databases.map((d) => ({
    ...d,
    write: d.write === 'no' ? 'yes' : d.write,
    missing: [],
  })),
  commands: [],
  awsCli: [],
  seatCommand: undefined,
};

export const STATUS_OFF: MetadataSyncStatus = {
  enabled: false,
  turnedOn: false,
  smusConfigured: true,
  lastPreview: null,
  lastRun: null,
};
export const STATUS_NEEDS_SMUS: MetadataSyncStatus = {
  enabled: false,
  turnedOn: true,
  smusConfigured: false,
  lastPreview: null,
  lastRun: null,
};
export const STATUS_NEVER_RUN: MetadataSyncStatus = { ...ON, lastPreview: null, lastRun: null };
/** No producers picked yet, and the export's projects set by the deployment. */
export const STATUS_NO_PRODUCERS: MetadataSyncStatus = {
  ...ON,
  projectIds: [],
  scope: {
    projects: [],
    projectsFrom: 'default',
    includeListings: true,
    listings: [
      { id: 'proj-analytics', name: 'Analytics' },
      { id: 'proj-finance', name: 'Finance data' },
    ],
    listingsFrom: 'env',
  },
  lastPreview: null,
  lastRun: null,
};
/** A first pass over a large lake: thousands of edits to adopt and fields to write. */
const MANY_TABLES = 2000;
const MANY: MetadataSyncReport = {
  ...PREVIEW,
  totals: {
    tables: 8664,
    adoptions: MANY_TABLES,
    conflicts: 1,
    writes: MANY_TABLES * 2,
    failed: 0,
  },
  tables: [
    ...PREVIEW.tables,
    ...Array.from({ length: MANY_TABLES }, (_, i) => ({
      database: i % 2 ? 'raw_sales' : 'sales_mart',
      table: `table_${String(i).padStart(4, '0')}`,
      projectId: 'proj-pipeline',
      adoptions: [
        { key: 'id', field: 'description' as const, value: `Row id of table ${i}.`, from: 'glue' },
      ],
      conflicts: [],
      sides: [
        {
          side: `smus:asset-${i}`,
          kind: 'smus' as const,
          label: `Table ${i}`,
          outcome: 'would-write' as const,
          writes: [
            { key: 'id', field: 'description' as const, value: `Row id of table ${i}.` },
            {
              key: '#table',
              field: 'description' as const,
              value: `Table ${i}, one row per thing.`,
            },
          ],
        },
      ],
    })),
  ],
};
export const STATUS_MANY_CHANGES: MetadataSyncStatus = {
  ...ON,
  lastPreview: MANY,
  lastRun: null,
};
export const STATUS_PREVIEWED: MetadataSyncStatus = {
  ...ON,
  lastPreview: PREVIEW,
  lastRun: RUN_CLEAN,
};
export const STATUS_IN_STEP: MetadataSyncStatus = {
  ...ON,
  projectIds: [],
  lastPreview: null,
  lastRun: RUN_CLEAN,
};
export const STATUS_REFUSED: MetadataSyncStatus = {
  ...ON,
  lastPreview: null,
  lastRun: RUN_REFUSED,
};

const tableRow = (
  database: string,
  table: string,
  over: Partial<MetadataSyncCatalogueRow> = {}
): MetadataSyncCatalogueRow => ({
  database,
  table,
  projectId: 'proj-pipeline',
  inGlue: Math.min(over.described ?? 12, 8),
  inSmus: over.described ?? 12,
  differ: (over.conflicts ?? 0) + (over.pending ?? 0),
  columns: 12,
  described: 12,
  tableDescribed: true,
  conflicts: 0,
  pending: 0,
  failed: 0,
  places: 2,
  ...over,
});

const CATALOGUE_BASE = {
  builtAt: ago(2),
  mode: 'preview' as const,
  survivorship: 'steward' as const,
  writes: true,
  projects: [
    { id: 'proj-pipeline', name: 'Sales data' },
    { id: 'proj-analytics', name: 'Analytics' },
  ],
};

/** A few tables in every state: one to settle, some to write, some bare, most described. */
export const CATALOGUE: MetadataSyncCatalogue = {
  ...CATALOGUE_BASE,
  tables: [
    tableRow('stg_sales', 'orders', {
      conflicts: 1,
      pending: 3,
      described: 9,
      lastChange: { at: ago(3), from: 'smus', fields: 2 },
    }),
    tableRow('stg_sales', 'customers', {
      pending: 4,
      described: 7,
      lastChange: { at: ago(26), from: 'glue', fields: 4 },
    }),
    tableRow('raw_sales', 'orders_raw', { described: 0, tableDescribed: false, columns: 18 }),
    tableRow('raw_sales', 'refunds_raw', { described: 0, tableDescribed: false, columns: 9 }),
    tableRow('stg_sales', 'refunds', { described: 4 }),
    tableRow('sales_mart', 'daily_revenue', { tableDescribed: false }),
    tableRow('sales_mart', 'orders_by_region', { projectId: 'proj-analytics', places: 3 }),
    tableRow('sales_mart', 'customer_value', {
      lastChange: { at: ago(24 * 12), from: 'resolved', fields: 1 },
    }),
    tableRow('stg_sales', 'returns', { failed: 1, pending: 2, described: 6 }),
    tableRow('raw_sales', 'legacy_orders', { noGlue: true, columns: 5, described: 5, places: 2 }),
  ],
};

const MANY_ROWS = 8664;
const SPREAD = 13;
/** As many tables as a whole lake: the list scrolls inside itself. */
export const CATALOGUE_MANY: MetadataSyncCatalogue = {
  ...CATALOGUE_BASE,
  tables: Array.from({ length: MANY_ROWS }, (_, i) =>
    tableRow(`lake_${String(i % 40).padStart(2, '0')}`, `table_${String(i).padStart(4, '0')}`, {
      described: i % SPREAD,
      tableDescribed: i % 3 !== 0,
      conflicts: i % 400 === 0 ? 1 : 0,
      pending: i % 90 === 0 ? 2 : 0,
      ...(i % 7 === 0 ? { lastChange: { at: ago(i), from: 'glue' as const, fields: 1 } } : {}),
    })
  ),
};

export const CATALOGUE_EMPTY: MetadataSyncCatalogue = {
  ...CATALOGUE_BASE,
  builtAt: null,
  mode: null,
  tables: [],
};

/** stg_sales.orders read now: one conflict, three fields Glue does not show, a little history. */
const TABLE_DETAIL: MetadataSyncTableDetail = {
  row: tableRow('stg_sales', 'orders', { conflicts: 1, pending: 3, described: 9 }),
  result: {
    database: 'stg_sales',
    table: 'orders',
    projectId: 'proj-pipeline',
    adoptions: [],
    conflicts: [
      {
        key: 'placed_at',
        field: 'description',
        kept: 'When the order was placed.',
        sides: {
          glue: 'Timestamp the customer submitted the order, in UTC.',
          [ASSET]: 'When the order was placed, store local time.',
        },
      },
    ],
    sides: [
      {
        side: 'glue',
        kind: 'glue',
        label: 'stg_sales.orders',
        outcome: 'would-write',
        writes: [
          { key: 'order_id', field: 'description', value: 'The order, one row each.' },
          { key: 'status', field: 'description', value: 'Where the order is in fulfilment.' },
          { key: '#table', field: 'description', value: 'Every order, cleaned.' },
        ],
      },
      { side: ASSET, kind: 'smus', label: 'Orders', outcome: 'unchanged', writes: [] },
    ],
  },
  places: [
    { side: 'glue', kind: 'glue', label: 'stg_sales.orders', read: true },
    { side: ASSET, kind: 'smus', label: 'Orders', read: true },
  ],
  fields: [
    {
      key: '#table',
      description: { value: 'Every order, cleaned.', from: 'smus', at: ago(30) },
      businessName: { value: 'Orders', from: 'smus', at: ago(30) },
      shown: {
        description: { [ASSET]: 'Every order, cleaned.' },
        businessName: { [ASSET]: 'Orders' },
      },
      state: {
        description: { glue: 'empty', [ASSET]: 'same' },
        businessName: { glue: 'none', [ASSET]: 'same' },
      },
    },
    {
      key: 'customer_id',
      description: { value: 'The customer who placed the order.', from: 'glue', at: ago(400) },
      shown: {
        description: {
          glue: 'The customer who placed the order.',
          [ASSET]: 'The customer who placed the order.',
        },
        businessName: {},
      },
      state: {
        description: { glue: 'same', [ASSET]: 'same' },
        businessName: { glue: 'none', [ASSET]: 'empty' },
      },
    },
    {
      key: 'order_id',
      description: { value: 'The order, one row each.', from: 'smus', at: ago(30) },
      shown: {
        description: { glue: 'Order identifier.', [ASSET]: 'The order, one row each.' },
        businessName: {},
      },
      state: {
        description: { glue: 'differs', [ASSET]: 'same' },
        businessName: { glue: 'none', [ASSET]: 'empty' },
      },
    },
    {
      key: 'placed_at',
      description: { value: 'When the order was placed.', from: 'glue', at: ago(200) },
      shown: {
        description: {
          glue: 'Timestamp the customer submitted the order, in UTC.',
          [ASSET]: 'When the order was placed, store local time.',
        },
        businessName: {},
      },
      state: {
        description: { glue: 'differs', [ASSET]: 'differs' },
        businessName: { glue: 'none', [ASSET]: 'empty' },
      },
    },
    {
      key: 'status',
      description: {
        value: 'Where the order is in fulfilment.',
        from: 'resolved',
        at: ago(72),
        by: 'dana@example.com',
      },
      shown: { description: { [ASSET]: 'Where the order is in fulfilment.' }, businessName: {} },
      state: {
        description: { glue: 'empty', [ASSET]: 'same' },
        businessName: { glue: 'none', [ASSET]: 'empty' },
      },
    },
    {
      key: 'warehouse_code',
      shown: { description: {}, businessName: {} },
      state: {
        description: { glue: 'empty', [ASSET]: 'empty' },
        businessName: { glue: 'none', [ASSET]: 'empty' },
      },
    },
  ],
  history: [
    {
      at: ago(72),
      key: 'status',
      field: 'description',
      from: 'resolved',
      value: 'Where the order is in fulfilment.',
      replaced: 'Order status.',
      by: 'dana@example.com',
    },
    {
      at: ago(200),
      key: 'placed_at',
      field: 'description',
      from: 'glue',
      value: 'When the order was placed.',
    },
  ],
  writes: true,
};

/** The steward's list, a table read on opening, and a pick or a sync that leaves it in step. */
export function descriptionsRoutes(catalogue: MetadataSyncCatalogue): MockRoute[] {
  let detail = TABLE_DETAIL;
  const settle = () => {
    detail = {
      ...detail,
      row: { ...detail.row, conflicts: 0, pending: 0 },
      result: {
        ...detail.result,
        conflicts: [],
        sides: detail.result.sides.map((s) => ({
          ...s,
          outcome: 'unchanged' as const,
          writes: [],
        })),
      },
    };
    return { body: { success: true, data: detail } };
  };
  return [
    {
      method: 'get',
      url: '/metadata-sync/tables',
      respond: () => ({ body: { success: true, data: catalogue } }),
    },
    {
      method: 'get',
      url: '/metadata-sync/table',
      respond: () => ({ body: { success: true, data: detail } }),
    },
    { method: 'post', url: '/metadata-sync/table/sync', respond: settle },
    {
      method: 'post',
      url: '/metadata-sync/resolve',
      respond: () => ({
        body: {
          success: true,
          data: { database: 'stg_sales', table: 'orders', key: 'placed_at', field: 'description' },
        },
      }),
    },
  ];
}

/** Status plus a pass that completes after a few polls and a conflict that can be settled. */
export function metadataSyncRoutes(
  status: MetadataSyncStatus,
  options: { statusError?: string; access?: MetadataSyncAccess } = {}
): MockRoute[] {
  let polls = 0;
  let current = status;
  let mode: 'preview' | 'run' = 'preview';
  const jobId = 'metadata-sync-story';
  const job = (): JobMetadata => {
    polls += 1;
    const done = polls >= POLLS_TO_FINISH;
    if (done) {
      const finished = { ...PREVIEW, mode, finishedAt: new Date().toISOString() };
      current =
        mode === 'preview'
          ? { ...current, lastPreview: finished }
          : { ...current, lastRun: finished };
    }
    return {
      jobId,
      jobType: 'metadata-sync',
      status: done ? 'completed' : 'processing',
      progress: Math.min(polls * PROGRESS_STEP, 100),
      message: done
        ? 'Preview: 42 tables, 2 edits adopted, 4 fields to write, 1 conflict'
        : `Read ${polls * 14} of 42 tables`,
      startTime: new Date().toISOString(),
    };
  };
  return [
    {
      method: 'get',
      url: '/metadata-sync/status',
      respond: () =>
        options.statusError
          ? { status: 500, body: { success: false, error: options.statusError } }
          : { body: { success: true, data: current } },
    },
    {
      method: 'get',
      url: '/metadata-sync/access',
      respond: () => ({ body: { success: true, data: options.access ?? ACCESS_NEEDS_WORK } }),
    },
    {
      method: 'post',
      url: '/metadata-sync/sync',
      respond: (request) => {
        polls = 0;
        mode = request.data?.includes('"run"') ? 'run' : 'preview';
        return {
          status: 202,
          body: { success: true, data: { jobId, status: 'queued', message: 'Queued' } },
        };
      },
    },
    {
      method: 'post',
      url: '/metadata-sync/resolve',
      respond: () => ({
        body: {
          success: true,
          data: { database: 'stg_sales', table: 'orders', key: 'placed_at', field: 'description' },
        },
      }),
    },
    {
      method: 'get',
      url: `/jobs/${jobId}`,
      respond: () => ({ body: { success: true, data: job() } }),
    },
  ];
}
