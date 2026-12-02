/**
 * The settings the portal exposes, and how each resolves.
 *
 * Resolution order is stored value -> environment variable -> default, and
 * every setting reports which one won. That order lets a deployment run from
 * env vars alone, then move values into the store one at a time without a
 * redeploy. Secrets are never stored: a sensitive setting is read-only and
 * only says whether its env var is set.
 *
 * Adding a setting means adding an entry here; the API and the settings page
 * render from this catalog, nothing is hard-coded elsewhere.
 */

export type SettingValue = string | boolean | string[];
export type SettingSource = 'stored' | 'env' | 'default';
type SettingType = 'string' | 'text' | 'select' | 'multiselect' | 'boolean';

/** Free-text guidance goes into model prompts; keep it to what a person would write. */
export const MAX_TEXT_SETTING_LENGTH = 4_000;

interface SettingSpec {
  key: string;
  label: string;
  description: string;
  type: SettingType;
  envVar: string;
  default?: SettingValue;
  sensitive?: boolean;
  options?: Array<{ value: string; label: string }>;
  /** Endpoint the UI fetches live choices from (multiselect). */
  optionsFrom?: string;
  /** A string must match this, when set; `patternHint` says how in the error. */
  pattern?: RegExp;
  patternHint?: string;
}

export interface SettingGroupSpec {
  id: string;
  title: string;
  description: string;
  settings: SettingSpec[];
}

export interface ResolvedSetting extends Omit<SettingSpec, 'default' | 'pattern' | 'patternHint'> {
  value?: SettingValue;
  source: SettingSource;
  sensitive: boolean;
}

export interface SettingsSnapshot {
  groups: Array<Omit<SettingGroupSpec, 'settings'> & { settings: ResolvedSetting[] }>;
  updatedAt?: string;
  updatedBy?: string;
}

/** A calculated-field prefix: letters, digits and underscores, starting with a letter. */
const FIELD_PREFIX = /^([A-Za-z][A-Za-z0-9_]{0,15})?$/;
const FIELD_PREFIX_HINT = 'up to 16 letters, digits or underscores, starting with a letter';

/** How often a scheduled run happens; manual means never by itself. */
const HISTORY_KEEP_OPTIONS = [
  { value: '10', label: '10 versions' },
  { value: '25', label: '25 versions' },
  { value: '50', label: '50 versions' },
  { value: '100', label: '100 versions' },
  { value: '250', label: '250 versions' },
];

const SCHEDULE_OPTIONS = [
  { value: 'manual', label: 'Manual' },
  { value: '4h', label: 'Every 4 hours' },
  { value: '6h', label: 'Every 6 hours' },
  { value: '12h', label: 'Every 12 hours' },
  { value: '24h', label: 'Every 24 hours' },
];

export const SETTINGS_CATALOG: SettingGroupSpec[] = [
  {
    id: 'smus',
    title: 'SageMaker Unified Studio',
    description:
      'The SMUS (DataZone) domain the portal reads published assets from, and which of its projects count.',
    settings: [
      {
        key: 'smus.domainId',
        label: 'Domain id',
        description: 'The DataZone domain identifier (dzd_...). Unset disables the integration.',
        type: 'string',
        envVar: 'SMUS_DOMAIN_ID',
      },
      {
        key: 'smus.region',
        label: 'Domain region',
        description: 'Region of the domain. Defaults to the portal region.',
        type: 'string',
        envVar: 'SMUS_DOMAIN_REGION',
      },
      {
        key: 'smus.portalUrl',
        label: 'Portal URL',
        description:
          'Override for custom domains. Derived from the domain id and region when empty.',
        type: 'string',
        envVar: 'SMUS_PORTAL_URL',
      },
      {
        key: 'smus.projectIds',
        label: 'Projects to read from',
        description:
          'Only listings owned by these projects are offered as dataset targets. Empty means every project in the domain.',
        type: 'multiselect',
        envVar: 'SMUS_PROJECT_IDS',
        optionsFrom: '/settings/smus/projects',
      },
      {
        key: 'smus.databasePatterns',
        label: 'Database patterns',
        description:
          "Comma-separated glob patterns a listing's Glue database must match, e.g. published_* or gold-*. Use this when a published layer is a database-name convention rather than a project. Empty means any database.",
        type: 'string',
        envVar: 'SMUS_DATABASE_PATTERNS',
      },
    ],
  },
  {
    id: 'metadataSync',
    title: 'Metadata sync',
    description:
      'Keeps the description of each table and column the same in Glue and in SageMaker Unified Studio, which AWS does not copy between. An edit made in either is adopted and copied to the other; text is put back on a table that was dropped and created again. Off by default: it is the one part of the portal that writes outside QuickSight. Needs SMUS configured. This switch alone lets a preview run; writing also needs the stack deployed with "metadataSync": true in cdk.context.json, and the Lake Formation and SMUS project grants the README lists. Whatever is missing is named on the card with its fix.',
    settings: [
      {
        key: 'metadataSync.enabled',
        label: 'Sync descriptions between Glue and SMUS',
        description:
          'Turns on the Metadata sync card on Operations: a preview, which writes nothing, and a run. Nothing runs by itself until a schedule is set.',
        type: 'boolean',
        envVar: 'METADATA_SYNC_ENABLED',
        default: false,
      },
      {
        key: 'metadataSync.projectIds',
        label: 'Projects to sync',
        description:
          "Every table asset each project owns is kept in step, published or not: usually the projects that produce your tables. This is separate from the projects the portal reads (SMUS › Projects to read from). A project is listed once the portal's role is a member of it, which the sync needs anyway: add the role as a contributor in SMUS, or paste the project id.",
        type: 'multiselect',
        envVar: 'METADATA_SYNC_PROJECT_IDS',
        optionsFrom: '/settings/smus/projects',
      },
      {
        key: 'metadataSync.includeListings',
        label: "Also sync the portal's published listings",
        description:
          "The published listings of the projects the portal reads, such as contract views. A view over one synced table takes that table's descriptions either way, when its own project is synced or this is on.",
        type: 'boolean',
        envVar: 'METADATA_SYNC_INCLUDE_LISTINGS',
        default: true,
      },
      {
        key: 'metadataSync.survivorship',
        label: 'When two places disagree',
        description:
          'An edit made in one place is always adopted and copied to the rest. This is for a field edited in two places since the last sync, or text found in a place the sync had never written. A person picks under Data catalog › Descriptions, or one kind of place always wins and the other is written over. A rule still leaves a field to a person when the winning place itself says two things.',
        type: 'select',
        envVar: 'METADATA_SYNC_SURVIVORSHIP',
        default: 'steward',
        options: [
          { value: 'steward', label: 'A person picks' },
          { value: 'smus', label: 'SageMaker Unified Studio wins' },
          { value: 'glue', label: 'Glue wins' },
        ],
      },
    ],
  },
  {
    id: 'planner',
    title: 'Planner',
    description: 'The model behind "describe what you want". Bedrock in deployed environments.',
    settings: [
      {
        key: 'planner.provider',
        label: 'Provider',
        description:
          'The CLI providers only work on a developer machine and are ignored inside Lambda.',
        type: 'select',
        envVar: 'PLANNER_PROVIDER',
        default: 'bedrock',
        options: [
          { value: 'bedrock', label: 'Amazon Bedrock' },
          {
            value: 'openai-compatible',
            label: 'OpenAI-compatible endpoint (Grok, OpenAI, gateways)',
          },
          { value: 'claude-cli', label: 'Local Claude CLI (development only)' },
          { value: 'codex-cli', label: 'Local Codex CLI (development only)' },
        ],
      },
      {
        key: 'planner.effort',
        label: 'How hard thinking models think',
        description:
          "For the models that think before answering (Claude Sonnet 5, Opus 5), in the planner and the assistant. Medium answers a well-specified ask in seconds; high is the model's own default and can spend a minute on each step of a plan; low is for quick, simple asks.",
        type: 'select',
        envVar: '',
        default: 'medium',
        options: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ],
      },
      {
        key: 'planner.modelId',
        label: 'Model id',
        description:
          "In the provider's own vocabulary, e.g. us.anthropic.claude-sonnet-4-6 or grok-4.",
        type: 'string',
        envVar: 'PLANNER_MODEL_ID',
      },
      {
        key: 'planner.region',
        label: 'Bedrock region',
        description: 'Defaults to the portal region.',
        type: 'string',
        envVar: 'PLANNER_REGION',
      },
      {
        key: 'planner.baseUrl',
        label: 'Endpoint base URL',
        description: 'OpenAI-compatible provider only, e.g. https://api.x.ai/v1.',
        type: 'string',
        envVar: 'PLANNER_BASE_URL',
      },
      {
        key: 'planner.apiKey',
        label: 'API key',
        description: 'OpenAI-compatible provider only. Secrets stay in the environment.',
        type: 'string',
        envVar: 'PLANNER_API_KEY',
        sensitive: true,
      },
    ],
  },
  {
    id: 'guidance',
    title: 'Authoring guidance',
    description:
      'How your organisation builds things. The assistant and the planner follow it when they choose datasets, lay out analyses and dashboards, propose visuals and place calculated fields. Write it the way you would brief a new analyst.',
    settings: [
      {
        key: 'guidance.fieldStrategy',
        label: 'Row-level calculated fields',
        description:
          'Where a row-level (scalar) calculated field should end up. Aggregations and table calculations always stay in the analysis.',
        type: 'select',
        envVar: '',
        default: 'none',
        options: [
          {
            value: 'source',
            label: 'Push down to the source (for example gold in a medallion lakehouse)',
          },
          { value: 'dataset', label: 'Materialise in the QuickSight dataset' },
          { value: 'none', label: 'No preference' },
        ],
      },
      {
        key: 'guidance.calcFieldPrefix',
        label: 'Calculated field prefix (analyses and dashboards)',
        description:
          'The prefix every calculated field defined in an analysis or dashboard starts with. The assistant and the planner name new fields with it.',
        type: 'string',
        envVar: '',
        default: 'c_',
        pattern: FIELD_PREFIX,
        patternHint: FIELD_PREFIX_HINT,
      },
      {
        key: 'guidance.datasetCalcFieldPrefix',
        label: 'Calculated field prefix (datasets)',
        description:
          'The prefix every calculated field defined in a dataset starts with, so a field says where it lives wherever it is used.',
        type: 'string',
        envVar: '',
        default: 'c_ds_',
        pattern: FIELD_PREFIX,
        patternHint: FIELD_PREFIX_HINT,
      },
      {
        key: 'guidance.architecture',
        label: 'Architecture',
        description:
          'The data platform and its rules, e.g. "Medallion lakehouse: bronze, silver, gold in Glue, published through SMUS. Always recommend pushing row-level logic down to gold."',
        type: 'text',
        envVar: '',
      },
      {
        key: 'guidance.datasets',
        label: 'Datasets',
        description:
          'How datasets are chosen and built: SPICE or direct query, reuse over new, naming, which sources.',
        type: 'text',
        envVar: '',
      },
      {
        key: 'guidance.explorations',
        label: 'Analyses and dashboards',
        description:
          'Layout standards to use, naming, folders, who they are shared with, analysis first or straight to a dashboard.',
        type: 'text',
        envVar: '',
      },
      {
        key: 'guidance.visuals',
        label: 'Visuals',
        description:
          'Chart conventions: KPIs first, preferred chart types, titles, date granularity, colours.',
        type: 'text',
        envVar: '',
      },
      {
        key: 'guidance.tagStandards',
        label: 'Tag standards',
        description:
          'The tag keys your organisation uses and the values each may take, one key per line as "key: value, value, value", e.g. "environment: dev, test, prod" and "lifecycle: draft, active, deprecated, retired". The assistant tags with these words and asks when a request fits none of them.',
        type: 'text',
        envVar: '',
      },
      {
        key: 'guidance.vocabulary',
        label: 'Vocabulary',
        description:
          'Your organisation\'s words for what to build, one per line as "phrase = meaning", e.g. "slicer = a dropdown filter in the control bar" or "scorecard = a KPI band of revenue, orders and margin". They are read before the built-in vocabulary.',
        type: 'text',
        envVar: '',
      },
    ],
  },
  {
    id: 'authoring',
    title: 'Authored assets',
    description:
      'Who can see what the portal builds (a copy saved in the Studio, or anything made through the assistant or the API). The person who builds it always owns it: their sign-in email is matched to their QuickSight user.',
    settings: [
      {
        key: 'authoring.defaultFolderIds',
        label: 'Put authored assets in these folders',
        description:
          'Every dashboard and analysis the portal creates is filed in these folders. A shared folder gives its members access, so this is how authored work reaches its audience without anyone being asked.',
        type: 'multiselect',
        envVar: '',
        optionsFrom: '/settings/quicksight/folders',
      },
      {
        key: 'authoring.datasetImportMode',
        label: 'New datasets hold their data in',
        description:
          "How a dataset the portal creates holds its data when the request does not say. SPICE imports it (QuickSight starts the first import on creation, and refreshes on the schedule you set); direct query runs the query on every view. QuickSight's console defaults to SPICE. An existing dataset is switched in the Studio or with PUT /api/assets/dataset/{id}/source.",
        type: 'select',
        envVar: '',
        default: 'SPICE',
        options: [
          { value: 'SPICE', label: 'SPICE' },
          { value: 'DIRECT_QUERY', label: 'Direct query' },
        ],
      },
      {
        key: 'authoring.editMode',
        label: 'Changes to an existing analysis or dashboard are made',
        description:
          'What the assistant and the planner do when asked to change an analysis or dashboard and the ask does not say. On a copy: the change is made on a new copy (named with the next version, v2, v3...) and the original is untouched until you decide; the safe default. In place: the asset itself is changed (a dashboard gets a new version; the previous definition stays in its history). Either way nothing runs until the person runs it.',
        type: 'select',
        envVar: '',
        default: 'copy',
        options: [
          { value: 'copy', label: 'On a copy (safe)' },
          { value: 'inPlace', label: 'In place' },
        ],
      },
      {
        key: 'authoring.defaultTags',
        label: 'Tag authored assets with',
        description:
          'Tags every dashboard and analysis the portal creates is written with, one per line as "key=value", e.g. "lifecycle=draft". They are part of the create call, so the asset never exists without them.',
        type: 'text',
        envVar: '',
      },
      {
        key: 'authoring.defaultTheme',
        label: 'Theme for authored assets',
        description:
          'The theme every new dashboard and analysis the portal builds from nothing wears: a custom theme\'s id (see Themes, where "Make default" sets it) or one QuickSight ships by name (CLASSIC, MIDNIGHT, SEASIDE, RAINIER). A copy keeps its source\'s theme.',
        type: 'string',
        envVar: '',
      },
    ],
  },
  {
    id: 'provenance',
    title: 'Provenance',
    description:
      'What the portal records about its own writes, so the timeline can say who was behind a change the Lambda role made.',
    settings: [
      {
        key: 'provenance.tagAssets',
        label: 'Tag written assets',
        description:
          'Tag every dashboard and analysis the portal writes with portal:authored-by, portal:channel and portal:at, so "made by an agent" is a filter anywhere tags are.',
        type: 'boolean',
        envVar: 'PROVENANCE_TAG_ASSETS',
        default: true,
      },
    ],
  },
  {
    id: 'schedules',
    title: 'Schedules',
    description:
      'Runs the portal starts by itself. Manual (the default) means only the buttons start them. One timer checks every hour; when a run is due and none of that kind is going, it starts one, SMUS first, then the metadata sync, then the export, then activity, one per hour, so each reads what the one before produced. Runs started this way show "schedule" as who started them.',
    settings: [
      {
        key: 'schedules.smus',
        label: 'SMUS export',
        description:
          'Reads the published listings and projects from SageMaker Unified Studio. Only when SMUS is configured.',
        type: 'select',
        envVar: '',
        default: 'manual',
        options: SCHEDULE_OPTIONS,
      },
      {
        key: 'schedules.metadataSync',
        label: 'Metadata sync',
        description:
          'Adopts edits and copies descriptions between Glue and SageMaker Unified Studio. Only when metadata sync is turned on.',
        type: 'select',
        envVar: '',
        default: 'manual',
        options: SCHEDULE_OPTIONS,
      },
      {
        key: 'schedules.export',
        label: 'Smart Sync export',
        description:
          'The incremental export of what changed in QuickSight: assets, definitions, permissions, tags. Skipped while one is running.',
        type: 'select',
        envVar: '',
        default: 'manual',
        options: SCHEDULE_OPTIONS,
      },
      {
        key: 'schedules.activity',
        label: 'Activity refresh',
        description: 'Views, viewers and load times from CloudWatch, and dataset refresh runs.',
        type: 'select',
        envVar: '',
        default: 'manual',
        options: SCHEDULE_OPTIONS,
      },
    ],
  },
  {
    id: 'history',
    title: 'History',
    description:
      'Every dashboard, analysis and dataset keeps its earlier definitions: a version is kept whenever an export, a refresh or a portal write finds the definition changed, with what changed in words. Any version can be compared with any other and restored.',
    settings: [
      {
        key: 'history.keep',
        label: 'Versions kept per asset',
        description: 'The oldest versions past this count are dropped when a new one is kept.',
        type: 'select',
        envVar: '',
        default: '50',
        options: HISTORY_KEEP_OPTIONS,
      },
    ],
  },
];

const SPECS_BY_KEY = new Map(SETTINGS_CATALOG.flatMap((g) => g.settings.map((s) => [s.key, s])));

export function settingSpec(key: string): SettingSpec | undefined {
  return SPECS_BY_KEY.get(key);
}

/** Env vars are strings; lists are comma-separated, booleans true/false. */
function parseEnvValue(spec: SettingSpec, raw: string): SettingValue {
  switch (spec.type) {
    case 'multiselect':
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    case 'boolean':
      return raw.trim().toLowerCase() === 'true';
    default:
      return raw;
  }
}

function isEmpty(value: SettingValue | undefined): boolean {
  return value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * Resolve one setting: stored value, else env, else default.
 * Sensitive settings never expose a value; they report whether the env var is set.
 */
export function resolveSetting(
  spec: SettingSpec,
  stored: Record<string, SettingValue | undefined>,
  env: NodeJS.ProcessEnv
): ResolvedSetting {
  // The pattern is the server's check; the served setting carries only its hint.
  const { default: defaultValue, pattern: _pattern, patternHint: _hint, ...rest } = spec;
  const base = { ...rest, sensitive: Boolean(spec.sensitive) };

  if (spec.sensitive) {
    return {
      ...base,
      value: Boolean(env[spec.envVar]),
      source: env[spec.envVar] ? 'env' : 'default',
    };
  }
  const storedValue = stored[spec.key];
  if (!isEmpty(storedValue)) {
    return { ...base, value: storedValue, source: 'stored' };
  }
  const raw = env[spec.envVar];
  if (raw !== undefined && raw !== '') {
    return { ...base, value: parseEnvValue(spec, raw), source: 'env' };
  }
  return { ...base, value: defaultValue, source: 'default' };
}

export function buildSnapshot(
  stored: Record<string, SettingValue | undefined>,
  env: NodeJS.ProcessEnv,
  meta: { updatedAt?: string; updatedBy?: string } = {}
): SettingsSnapshot {
  return {
    groups: SETTINGS_CATALOG.map((group) => ({
      id: group.id,
      title: group.title,
      description: group.description,
      settings: group.settings.map((spec) => resolveSetting(spec, stored, env)),
    })),
    ...meta,
  };
}

/** The effective (non-sensitive) value of one key, for config readers. */
export function effectiveValue(
  key: string,
  stored: Record<string, SettingValue | undefined>,
  env: NodeJS.ProcessEnv
): SettingValue | undefined {
  const spec = settingSpec(key);
  if (!spec || spec.sensitive) {
    return undefined;
  }
  return resolveSetting(spec, stored, env).value;
}

/** Validate a proposed update against the catalog. Returns the normalised values. */
export function validateUpdate(
  values: Record<string, unknown>
): Record<string, SettingValue | null> {
  const out: Record<string, SettingValue | null> = {};
  for (const [key, raw] of Object.entries(values)) {
    const spec = settingSpec(key);
    if (!spec) {
      throw new Error(`Unknown setting '${key}'`);
    }
    if (spec.sensitive) {
      throw new Error(`'${key}' is a secret and can only be set through the environment`);
    }
    if (raw === null) {
      out[key] = null;
      continue;
    }
    switch (spec.type) {
      case 'string':
        if (typeof raw !== 'string') {
          throw new Error(`'${key}' must be a string`);
        }
        if (spec.pattern && !spec.pattern.test(raw.trim())) {
          throw new Error(`'${key}' must be ${spec.patternHint ?? `like ${spec.pattern}`}`);
        }
        out[key] = raw.trim();
        break;
      case 'text':
        if (typeof raw !== 'string') {
          throw new Error(`'${key}' must be text`);
        }
        if (raw.trim().length > MAX_TEXT_SETTING_LENGTH) {
          throw new Error(`'${key}' must be at most ${MAX_TEXT_SETTING_LENGTH} characters`);
        }
        out[key] = raw.trim();
        break;
      case 'boolean':
        if (typeof raw !== 'boolean') {
          throw new Error(`'${key}' must be true or false`);
        }
        out[key] = raw;
        break;
      case 'select': {
        if (typeof raw !== 'string' || !spec.options?.some((o) => o.value === raw)) {
          throw new Error(
            `'${key}' must be one of: ${spec.options?.map((o) => o.value).join(', ')}`
          );
        }
        out[key] = raw;
        break;
      }
      case 'multiselect':
        if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string')) {
          throw new Error(`'${key}' must be a list of strings`);
        }
        out[key] = raw.map((v: string) => v.trim()).filter(Boolean);
        break;
    }
  }
  return out;
}
