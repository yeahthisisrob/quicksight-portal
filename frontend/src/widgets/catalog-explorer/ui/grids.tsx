/**
 * What one row shows at each grain of the explorer: its columns, the chips
 * that sort it by state, and the lists it filters by. The facets share
 * their ids across grains (project, database, table, dataset), so a pick
 * made at one grain still holds at the next.
 */
import {
  CheckCircleOutlined,
  CloudOffOutlined,
  ErrorOutlineOutlined,
  HelpOutlineOutlined,
  RadioButtonUncheckedOutlined,
  SyncOutlined,
  TonalityOutlined,
  WarningAmberOutlined,
} from '@mui/icons-material';
import { Box, LinearProgress, Stack } from '@mui/material';
import type { GridColDef } from '@mui/x-data-grid';
import { formatDistanceToNow } from 'date-fns';
import type { ReactNode } from 'react';

import type { ColumnKind } from '@/features/data-catalog';
import { CHANGED_SPANS, changedWithin, placeName } from '@/features/metadata-sync';

import type { FilterFacet, FilterKind } from '@/shared/design-system';

import {
  type ColumnNode,
  type DatasetNode,
  type GroupNode,
  percentOf,
  projectOf,
  REACH,
  type TableNode,
  type TableState,
} from '../model/explore';

const FULL = 100;
const BAR_WIDTH = 64;
const COUNT_WIDTH = 120;
const ICON_WIDTH = 36;
const DESC_FIRST = ['desc', 'asc', null] as const;

const text = (value: string, mono = false) => (
  <Box
    component="span"
    title={value}
    sx={{ fontSize: '0.8125rem', ...(mono ? { fontFamily: 'monospace', fontWeight: 600 } : {}) }}
  >
    {value}
  </Box>
);

/** A count that reads as nothing when it is none, so the ones that are something stand out. */
const count = (n: number) => (
  <Box
    component="span"
    sx={{
      fontSize: '0.8125rem',
      fontVariantNumeric: 'tabular-nums',
      color: n === 0 ? 'text.disabled' : 'text.primary',
    }}
  >
    {n.toLocaleString()}
  </Box>
);

const icon = (node: ReactNode) => (
  <Box sx={{ display: 'flex', alignItems: 'center', height: '100%', fontSize: 16 }}>{node}</Box>
);

/** A share as a bar with its words beside it; nothing when the share is not known. */
const bar = (coverage: number, words: string) =>
  coverage < 0 ? null : (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
      <LinearProgress
        variant="determinate"
        value={coverage * FULL}
        color={coverage === 1 ? 'success' : 'primary'}
        sx={{ width: BAR_WIDTH, flexShrink: 0, borderRadius: 1 }}
      />
      {text(words)}
    </Stack>
  );

function numberOf<R extends object>(
  field: keyof R & string,
  headerName: string,
  description?: string
): GridColDef<R> {
  return {
    field,
    headerName,
    description,
    type: 'number',
    width: COUNT_WIDTH,
    sortingOrder: DESC_FIRST,
    renderCell: ({ row }) => count(row[field] as number),
  };
}

const ago = (at: number) => (at ? formatDistanceToNow(new Date(at), { addSuffix: true }) : '');

function lastChange<R extends { changedAt: number }>(
  render: (row: R) => string = (row) => ago(row.changedAt)
): GridColDef<R> {
  return {
    field: 'changedAt',
    headerName: 'Last change',
    width: 170,
    description: 'When a description was last taken from a place or picked by a person',
    sortingOrder: DESC_FIRST,
    renderCell: ({ row }) => text(render(row)),
  };
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

// Tables ----------------------------------------------------------------

export const TABLE_KINDS: FilterKind<TableState>[] = [
  {
    value: 'steward',
    label: 'Needs a person',
    icon: <WarningAmberOutlined fontSize="inherit" color="warning" />,
  },
  {
    value: 'failed',
    label: 'Failed',
    icon: <ErrorOutlineOutlined fontSize="inherit" color="error" />,
  },
  { value: 'pending', label: 'To write', icon: <SyncOutlined fontSize="inherit" color="info" /> },
  {
    value: 'bare',
    label: 'Not described',
    icon: <RadioButtonUncheckedOutlined fontSize="inherit" color="disabled" />,
  },
  {
    value: 'partial',
    label: 'Partly described',
    icon: <TonalityOutlined fontSize="inherit" color="action" />,
  },
  {
    value: 'complete',
    label: 'Described',
    icon: <CheckCircleOutlined fontSize="inherit" color="success" />,
  },
  {
    value: 'unsynced',
    label: 'Not synced',
    icon: <CloudOffOutlined fontSize="inherit" color="disabled" />,
  },
];

const waitingOf = (row: TableNode) => {
  const sync = row.sync;
  if (!sync) return '';
  return [
    sync.conflicts > 0 ? `${plural(sync.conflicts, 'field')} to settle` : '',
    sync.failed > 0 ? `${plural(sync.failed, 'place')} failed` : '',
    sync.pending > 0 ? `${plural(sync.pending, 'field')} to write` : '',
    sync.noGlue ? 'not in Glue' : '',
  ]
    .filter(Boolean)
    .join(' · ');
};

const REACH_WEIGHT = 1_000_000;
/** "2 datasets · 4 dashboards", "Published", or nothing for a table that stays in the lake. */
const reachOf = (row: TableNode) => {
  if (row.reach === REACH.known) return '';
  if (row.reach === REACH.published) return 'Published';
  return [
    plural(row.datasetCount, 'dataset'),
    row.dashboards > 0 ? plural(row.dashboards, 'dashboard') : '',
  ]
    .filter(Boolean)
    .join(' · ');
};

const changeOf = (row: TableNode) => {
  const last = row.sync?.lastChange;
  return last
    ? `${ago(row.changedAt)} · ${last.from === 'resolved' ? 'a person' : placeName(last.from)}`
    : '';
};

const TABLE_COLUMNS: GridColDef<TableNode>[] = [
  {
    field: 'state',
    headerName: '',
    width: ICON_WIDTH,
    sortable: false,
    renderCell: ({ row }) => icon(TABLE_KINDS.find((k) => k.value === row.state)?.icon),
  },
  {
    field: 'name',
    headerName: 'Table',
    flex: 1,
    minWidth: 170,
    renderCell: ({ row }) => text(row.name),
  },
  {
    field: 'project',
    headerName: 'Project',
    width: 120,
    renderCell: ({ row }) => text(row.project),
  },
  {
    field: 'coverage',
    headerName: 'Columns described',
    width: 160,
    description: 'Columns with a description in Glue or SMUS, as the metadata sync last found them',
    renderCell: ({ row }) =>
      row.described === undefined
        ? text(row.columns ? `${row.columns.toLocaleString()} columns` : '')
        : bar(row.coverage, `${row.described.toLocaleString()} of ${row.columns.toLocaleString()}`),
  },
  {
    field: 'reach',
    headerName: 'Reaches',
    width: 180,
    description:
      'How far it gets: published in SageMaker Unified Studio, the QuickSight datasets reading it, the dashboards on those',
    // By how far, then by how many read it.
    valueGetter: (_, row) => row.reach * REACH_WEIGHT + row.dashboards * FULL + row.datasetCount,
    sortingOrder: DESC_FIRST,
    renderCell: ({ row }) => text(reachOf(row)),
  },
  {
    field: 'waiting',
    headerName: 'Waiting',
    width: 150,
    valueGetter: (_, row) =>
      (row.sync?.conflicts ?? 0) * FULL + (row.sync?.failed ?? 0) + (row.sync?.pending ?? 0) / FULL,
    sortingOrder: DESC_FIRST,
    renderCell: ({ row }) => text(waitingOf(row)),
  },
  lastChange<TableNode>(changeOf),
];

export const TABLE_FACETS: FilterFacet<TableNode>[] = [
  { id: 'project', label: 'Projects', valueOf: projectOf },
  { id: 'database', label: 'Databases', valueOf: (row) => row.database || undefined },
  { id: 'dataset', label: 'Datasets', valueOf: (row) => row.datasets },
  {
    id: 'changed',
    label: 'Changed',
    valueOf: (row) => changedWithin(row.changedAt, Date.now()),
    order: CHANGED_SPANS,
  },
];

// Columns ---------------------------------------------------------------

export const COLUMN_KINDS: FilterKind<ColumnKind>[] = [
  {
    value: 'matched',
    label: 'Matched to SMUS',
    icon: <CheckCircleOutlined fontSize="inherit" color="success" />,
  },
  {
    value: 'unnamed',
    label: 'Not named by its SMUS table',
    icon: <HelpOutlineOutlined fontSize="inherit" color="warning" />,
  },
  {
    value: 'outside',
    label: 'No SMUS table',
    icon: <RadioButtonUncheckedOutlined fontSize="inherit" color="disabled" />,
  },
];

/** A column's description across Glue and SMUS, in words; most pressing first. */
export const TEXT_STATE: Record<ColumnNode['text'], { label: string; color: string }> = {
  conflict: { label: 'Waiting for a pick', color: 'warning.main' },
  differs: { label: 'Says different things', color: 'error.main' },
  missing: { label: 'Missing in a place', color: 'warning.main' },
  none: { label: 'Not described', color: 'text.secondary' },
  step: { label: 'In step', color: 'success.main' },
  unknown: { label: 'Not synced', color: 'text.disabled' },
};
const TEXT_ORDER = Object.keys(TEXT_STATE);

export const COLUMN_COLUMNS: GridColDef<ColumnNode>[] = [
  {
    field: 'kind',
    headerName: '',
    width: ICON_WIDTH,
    sortable: false,
    renderCell: ({ row }) => icon(COLUMN_KINDS.find((k) => k.value === row.kind)?.icon),
  },
  {
    field: 'name',
    headerName: 'Column',
    width: 210,
    renderCell: ({ row }) => text(row.name, true),
  },
  { field: 'type', headerName: 'Type', width: 100, renderCell: ({ row }) => text(row.type) },
  {
    field: 'description',
    headerName: 'Description',
    flex: 1,
    minWidth: 200,
    renderCell: ({ row }) => text(row.description),
  },
  {
    field: 'text',
    headerName: 'In Glue and SMUS',
    width: 160,
    description:
      'How its description stands across Glue and SMUS, as the metadata sync last found it',
    valueGetter: (_, row) => TEXT_ORDER.indexOf(row.text),
    renderCell: ({ row }) => (
      <Box component="span" sx={{ fontSize: '0.8125rem', color: TEXT_STATE[row.text].color }}>
        {row.text === 'unknown' ? '' : TEXT_STATE[row.text].label}
      </Box>
    ),
  },
  {
    field: 'tableName',
    headerName: 'Table',
    width: 200,
    renderCell: ({ row }) => text(row.tableName),
  },
  numberOf<ColumnNode>('datasetCount', 'Datasets', 'Datasets that expose the column'),
  numberOf<ColumnNode>('dashboards', 'Dashboards', 'Dashboards that use it'),
  numberOf<ColumnNode>('visuals', 'Visuals', 'Visuals that use it'),
  numberOf<ColumnNode>('calculatedCount', 'Calculated', 'Calculated fields that read it'),
];

export const COLUMN_FACETS: FilterFacet<ColumnNode>[] = [
  { id: 'project', label: 'Projects', valueOf: (row) => row.project || undefined },
  { id: 'database', label: 'Databases', valueOf: (row) => row.database || undefined },
  { id: 'table', label: 'Tables', valueOf: (row) => row.tableName || undefined },
  { id: 'dataset', label: 'Datasets', valueOf: (row) => row.datasetNames },
  {
    id: 'text',
    label: 'In Glue and SMUS',
    valueOf: (row) => TEXT_STATE[row.text].label,
    order: Object.values(TEXT_STATE).map((state) => state.label),
  },
  { id: 'type', label: 'Types', valueOf: (row) => row.type || undefined },
];

// Datasets --------------------------------------------------------------

const shareOf = <R extends { columns: number }>(
  field: keyof R & string,
  headerName: string,
  description: string
): GridColDef<R> => ({
  field,
  headerName,
  description,
  width: 170,
  valueGetter: (_, row) => (row.columns === 0 ? -1 : (row[field] as number) / row.columns),
  sortingOrder: DESC_FIRST,
  renderCell: ({ row }) =>
    row.columns === 0
      ? null
      : bar((row[field] as number) / row.columns, percentOf(row[field] as number, row.columns)),
});

export const DATASET_COLUMNS: GridColDef<DatasetNode>[] = [
  {
    field: 'name',
    headerName: 'Dataset',
    flex: 1,
    minWidth: 240,
    renderCell: ({ row }) => text(row.name),
  },
  {
    field: 'tables',
    headerName: 'Reads',
    flex: 1,
    minWidth: 220,
    valueGetter: (_, row) => row.tables.join(', '),
    renderCell: ({ row }) =>
      text(
        row.tableCount > 2
          ? `${row.tables[0]} and ${row.tableCount - 1} more`
          : row.tables.join(', ')
      ),
  },
  numberOf<DatasetNode>('columns', 'Columns', 'Plain columns it exposes'),
  shareOf<DatasetNode>(
    'matched',
    'Matched to SMUS',
    'Of its columns, the ones tied to a column SMUS names'
  ),
  shareOf<DatasetNode>(
    'described',
    'Described',
    'Of its columns, the ones with a description in SMUS'
  ),
  numberOf<DatasetNode>(
    'onDashboards',
    'On dashboards',
    'Of its columns, the ones a dashboard uses'
  ),
];

export const DATASET_FACETS: FilterFacet<DatasetNode>[] = [
  { id: 'project', label: 'Projects', valueOf: (row) => row.projects },
  { id: 'table', label: 'Tables', valueOf: (row) => row.tables },
];

// Projects and databases ------------------------------------------------

const GROUP_NUMBERS: GridColDef<GroupNode>[] = [
  numberOf<GroupNode>('tables', 'Tables'),
  {
    field: 'coverage',
    headerName: 'Columns described',
    width: 180,
    description: 'Over the tables the metadata sync covers',
    sortingOrder: DESC_FIRST,
    renderCell: ({ row }) => bar(row.coverage, `${Math.round(row.coverage * FULL)}%`),
  },
  numberOf<GroupNode>('published', 'Published', 'Tables published as an asset in SMUS'),
  numberOf<GroupNode>('inDatasets', 'In datasets', 'Tables a QuickSight dataset reads'),
  numberOf<GroupNode>('onDashboards', 'On dashboards', 'Tables a dashboard is built on'),
  numberOf<GroupNode>('waiting', 'To settle', 'Fields waiting for a person to pick'),
  lastChange<GroupNode>(),
];

export const PROJECT_COLUMNS: GridColDef<GroupNode>[] = [
  {
    field: 'name',
    headerName: 'Project',
    flex: 1,
    minWidth: 220,
    renderCell: ({ row }) => text(row.name),
  },
  ...GROUP_NUMBERS,
];

export const DATABASE_COLUMNS: GridColDef<GroupNode>[] = [
  {
    field: 'name',
    headerName: 'Database',
    flex: 1,
    minWidth: 220,
    renderCell: ({ row }) => text(row.name),
  },
  {
    field: 'projects',
    headerName: 'Project',
    width: 160,
    valueGetter: (_, row) => row.projects.join(', '),
    renderCell: ({ row }) => text(row.projects.join(', ')),
  },
  ...GROUP_NUMBERS,
];

export const DATABASE_FACETS: FilterFacet<GroupNode>[] = [
  { id: 'project', label: 'Projects', valueOf: (row) => row.projects },
];

// What there is to go on -------------------------------------------------

/**
 * What the explorer has to go on. Without SageMaker Unified Studio there
 * are no tables, only what QuickSight has; without a metadata sync pass
 * nothing is known of how the descriptions stand.
 */
export interface Sources {
  /** Tables are known: SMUS publishes some, or the metadata sync covers some. */
  tables: boolean;
  /** A metadata sync pass has read the tables. */
  sync: boolean;
}

/** Columns and filters, by field or id, that say nothing without a metadata sync pass. */
const NEEDS_SYNC = new Set(['state', 'coverage', 'waiting', 'changedAt', 'changed', 'text']);
/** ... and the ones that say nothing without tables to tie to. */
const NEEDS_TABLES = new Set([
  'kind',
  'description',
  'tableName',
  'tables',
  'matched',
  'described',
  'project',
  'database',
  'table',
]);

/** The columns, filters or kinds that have something to say with these sources. */
export function fitting<T extends { field: string } | { id: string }>(
  items: readonly T[],
  sources: Sources
): T[] {
  return items.filter((item) => {
    const name = 'field' in item ? item.field : item.id;
    return (sources.sync || !NEEDS_SYNC.has(name)) && (sources.tables || !NEEDS_TABLES.has(name));
  });
}

/** The tables grid; before a sync pass, how many columns a table has stands in for how many are described. */
export function tableColumns(sources: Sources): GridColDef<TableNode>[] {
  const fitted = fitting(TABLE_COLUMNS, sources);
  if (sources.sync) return fitted;
  const [name, ...rest] = fitted;
  return name
    ? [name, ...rest.slice(0, 1), numberOf<TableNode>('columns', 'Columns'), ...rest.slice(1)]
    : [];
}
