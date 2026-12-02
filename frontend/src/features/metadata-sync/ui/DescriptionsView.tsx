/**
 * DescriptionsView - the steward's side of the metadata sync, in the Data
 * catalog: every table the sync covers as the last pass found it, how much
 * of each is described, and first the ones that need a person. A table
 * clicked opens beside the list to settle its conflicts and sync it now.
 * The words themselves are written where they live, in Glue or SageMaker
 * Unified Studio; the sync carries them to the other.
 */
import {
  CheckCircleOutlined,
  CompareArrows,
  ErrorOutlineOutlined,
  RadioButtonUncheckedOutlined,
  SyncOutlined,
  TonalityOutlined,
  WarningAmberOutlined,
} from '@mui/icons-material';
import { Alert, Box, Button, LinearProgress, Link, Stack, Typography } from '@mui/material';
import type { GridColDef } from '@mui/x-data-grid';
import { formatDistanceToNow } from 'date-fns';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { getApiErrorMessage } from '@/shared/api';
import {
  EmptyState,
  type FilterFacet,
  FilterGrid,
  type FilterKind,
  StatStrip,
} from '@/shared/design-system';

import {
  catalogueTotals,
  percent,
  SURVIVORSHIP_LABEL,
  type TableKind,
  type TableRow,
  tableMatches,
  tableRows,
} from '../lib/catalogue';
import { useDescriptions } from '../model/useDescriptions';
import { TableDetail } from './TableDetail';

const OPERATIONS = '/operations?tab=metadata-sync';
const SETTINGS = '/settings?section=metadataSync';
const GRID_HEIGHT = 520;
const BAR_WIDTH = 72;
const FULL = 100;

const KINDS: FilterKind<TableKind>[] = [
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
    label: 'Partly',
    icon: <TonalityOutlined fontSize="inherit" color="action" />,
  },
  {
    value: 'complete',
    label: 'Described',
    icon: <CheckCircleOutlined fontSize="inherit" color="success" />,
  },
];

const FACETS: FilterFacet<TableRow>[] = [
  { id: 'project', label: 'Projects', valueOf: (row) => row.project || 'No project' },
  { id: 'database', label: 'Databases', valueOf: (row) => row.database },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

const waitingOf = (row: TableRow) =>
  [
    row.conflicts > 0 ? `${plural(row.conflicts, 'field')} to settle` : '',
    row.failed > 0 ? `${plural(row.failed, 'place')} failed` : '',
    row.pending > 0 ? `${plural(row.pending, 'field')} to write` : '',
    row.noGlue ? 'not in Glue' : '',
  ]
    .filter(Boolean)
    .join(' · ');

const text = (value: string) => (
  <Box component="span" title={value} sx={{ fontSize: '0.8125rem' }}>
    {value}
  </Box>
);

const COLUMNS: GridColDef<TableRow>[] = [
  {
    field: 'kind',
    headerName: '',
    width: 36,
    sortable: false,
    renderCell: ({ row }) => (
      <Box sx={{ display: 'flex', alignItems: 'center', height: '100%', fontSize: 16 }}>
        {KINDS.find((k) => k.value === row.kind)?.icon}
      </Box>
    ),
  },
  {
    field: 'name',
    headerName: 'Table',
    flex: 1,
    minWidth: 260,
    renderCell: ({ row }) => text(row.name),
  },
  {
    field: 'project',
    headerName: 'Project',
    width: 180,
    renderCell: ({ row }) => text(row.project),
  },
  {
    field: 'coverage',
    headerName: 'Columns described',
    width: 190,
    renderCell: ({ row }) => (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
        <LinearProgress
          variant="determinate"
          value={row.coverage * FULL}
          color={row.coverage === 1 ? 'success' : 'primary'}
          sx={{ width: BAR_WIDTH, flexShrink: 0, borderRadius: 1 }}
        />
        {text(`${row.described.toLocaleString()} of ${row.columns.toLocaleString()}`)}
      </Stack>
    ),
  },
  {
    field: 'inGlue',
    headerName: 'In Glue',
    width: 90,
    type: 'number',
    renderCell: ({ row }) => text(row.inGlue === undefined ? '' : row.inGlue.toLocaleString()),
  },
  {
    field: 'inSmus',
    headerName: 'In SMUS',
    width: 90,
    type: 'number',
    renderCell: ({ row }) => text(row.inSmus === undefined ? '' : row.inSmus.toLocaleString()),
  },
  {
    field: 'differ',
    headerName: 'Differ',
    width: 90,
    type: 'number',
    description: 'Fields the places do not agree on',
    renderCell: ({ row }) => text(row.differ ? row.differ.toLocaleString() : ''),
  },
  {
    field: 'conflicts',
    headerName: 'Waiting',
    width: 230,
    valueGetter: (_, row) => row.conflicts * FULL + row.failed + row.pending / FULL,
    renderCell: ({ row }) => text(waitingOf(row)),
  },
];

export function DescriptionsView() {
  const tables = useDescriptions();
  const [open, setOpen] = useState<{ database: string; table: string } | null>(null);
  const rows = useMemo(() => (tables.data ? tableRows(tables.data) : []), [tables.data]);
  const totals = useMemo(() => catalogueTotals(rows), [rows]);

  if (tables.isLoading) return <LinearProgress />;
  if (tables.isError || !tables.data) {
    return (
      <Alert severity="error">
        {getApiErrorMessage(tables.error, 'The synced tables could not be read')}
      </Alert>
    );
  }
  const data = tables.data;
  if (!data.builtAt || rows.length === 0) {
    return (
      <EmptyState
        icon={<CompareArrows />}
        title="No pass has read the tables yet"
        description="This lists every table the metadata sync covers, how much of each is described, and what needs a person. A preview on Operations reads them and writes nothing."
        action={
          <Button component={RouterLink} to={OPERATIONS} variant="contained">
            Open Metadata sync
          </Button>
        }
      />
    );
  }
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Descriptions are written where they live, in Glue or in SageMaker Unified Studio. An edit in
        one is adopted and copied to the other; what the sync cannot decide waits here. As the{' '}
        {data.mode === 'run' ? 'run' : 'preview'} found them{' '}
        {formatDistanceToNow(new Date(data.builtAt), { addSuffix: true })}:{' '}
        <Link component={RouterLink} to={OPERATIONS}>
          read them again
        </Link>
        .
      </Typography>
      <StatStrip
        ariaLabel="How the synced tables stand"
        items={[
          { label: 'Tables', value: totals.tables.toLocaleString() },
          {
            label: 'Columns described',
            value: percent(totals.described, totals.columns),
            hint: `${totals.described.toLocaleString()} of ${totals.columns.toLocaleString()}`,
          },
          {
            label: 'Need a person',
            value: totals.conflicts.toLocaleString(),
            hint:
              totals.conflicts > 0
                ? `in ${plural(totals.conflictTables, 'table')}`
                : 'Nothing to settle',
          },
          {
            label: 'Fields to write',
            value: totals.pending.toLocaleString(),
            hint: totals.pending > 0 ? 'A run writes them' : 'Every place agrees',
          },
          { label: 'Tables not described', value: totals.bare.toLocaleString() },
        ]}
      />
      <Typography variant="caption" color="text.secondary">
        When two places disagree: {SURVIVORSHIP_LABEL[data.survivorship]}.{' '}
        <Link component={RouterLink} to={SETTINGS}>
          Change the rule
        </Link>
      </Typography>
      <FilterGrid<TableRow, TableKind>
        rows={rows}
        columns={COLUMNS}
        kinds={KINDS}
        kindOf={(row) => row.kind}
        facets={FACETS}
        matches={tableMatches}
        placeholder="Find a table"
        noun="table"
        ariaLabel="Every table the sync covers"
        height={GRID_HEIGHT}
        onRowOpen={(row) => setOpen({ database: row.database, table: row.table })}
        testId="descriptions-grid"
      />
      <TableDetail open={open} onClose={() => setOpen(null)} />
    </Stack>
  );
}
