/**
 * ChangesGrid - every change a pass found, in the grid the job log uses:
 * conflicts waiting for a pick, edits adopted, fields written (or to write)
 * and places that failed, filtered by kind and by text, scrolling inside
 * the card however many thousand there are. A conflict clicked opens its
 * pick; any other change opens its whole text.
 */
import {
  CheckCircleOutlined,
  ErrorOutlineOutlined,
  FileDownloadDoneOutlined,
  WarningAmberOutlined,
} from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import type { GridColDef } from '@mui/x-data-grid';
import { useMemo } from 'react';

import type {
  MetadataSyncReport,
  MetadataSyncResolveRequest,
} from '@/shared/api/modules/metadataSync';
import { FilterGrid, FilterGridDetail, type FilterKind } from '@/shared/design-system';

import {
  type ChangeKind,
  type ChangeRow,
  changeMatches,
  changeRows,
  fieldLabel,
} from '../lib/changes';
import { ConflictRow } from './ConflictRow';

const kindsOf = (preview: boolean): FilterKind<ChangeKind>[] => [
  {
    value: 'conflict',
    label: 'Conflicts',
    icon: <WarningAmberOutlined fontSize="inherit" color="warning" />,
  },
  {
    value: 'adopted',
    label: preview ? 'To adopt' : 'Adopted',
    icon: <FileDownloadDoneOutlined fontSize="inherit" color="info" />,
  },
  {
    value: 'write',
    label: preview ? 'To write' : 'Written',
    icon: <CheckCircleOutlined fontSize="inherit" color="success" />,
  },
  {
    value: 'failed',
    label: 'Failed',
    icon: <ErrorOutlineOutlined fontSize="inherit" color="error" />,
  },
];

const text = (value: string) => (
  <Box component="span" title={value} sx={{ fontSize: '0.8125rem' }}>
    {value}
  </Box>
);

const columns = (kinds: FilterKind<ChangeKind>[]): GridColDef<ChangeRow>[] => [
  {
    field: 'kind',
    headerName: '',
    width: 36,
    sortable: false,
    renderCell: ({ row }) => (
      <Box sx={{ display: 'flex', alignItems: 'center', height: '100%', fontSize: 16 }}>
        {kinds.find((k) => k.value === row.kind)?.icon}
      </Box>
    ),
  },
  { field: 'name', headerName: 'Table', width: 240, renderCell: ({ row }) => text(row.name) },
  {
    field: 'key',
    headerName: 'Field',
    width: 200,
    valueGetter: (_, row) => fieldLabel(row.key, row.field),
    renderCell: ({ value }) => text(String(value)),
  },
  { field: 'place', headerName: 'Where', width: 160, renderCell: ({ row }) => text(row.place) },
  {
    field: 'value',
    headerName: 'Text',
    flex: 1,
    minWidth: 240,
    renderCell: ({ row }) => text(row.value),
  },
];

export function ChangesGrid({
  report,
  filter,
  onFilter,
  busy,
  settled,
  onPick,
}: {
  report: MetadataSyncReport;
  filter: string;
  onFilter: (text: string) => void;
  busy: boolean;
  settled: Record<string, string>;
  onPick: (pick: MetadataSyncResolveRequest) => void;
}) {
  const preview = report.mode === 'preview';
  const rows = useMemo(() => changeRows(report), [report]);
  const kinds = useMemo(() => kindsOf(preview), [preview]);
  const cols = useMemo(() => columns(kinds), [kinds]);
  if (rows.length === 0) return null;
  return (
    <FilterGrid<ChangeRow, ChangeKind>
      rows={rows}
      columns={cols}
      kinds={kinds}
      kindOf={(row) => row.kind}
      matches={changeMatches}
      placeholder="Filter by table, column, place or text"
      noun="change"
      ariaLabel="What the pass found"
      text={filter}
      onTextChange={onFilter}
      renderDetail={(row) => (
        <FilterGridDetail>
          {row.conflict ? (
            <ConflictRow
              table={row.table}
              conflict={row.conflict}
              settled={settled[`${row.name}:${row.conflict.key}:${row.conflict.field}`]}
              busy={busy}
              onPick={onPick}
            />
          ) : (
            <>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {row.name}: {fieldLabel(row.key, row.field)} · {row.place}
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>
                {row.value}
              </Typography>
              {row.was && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', mt: 0.5 }}
                >
                  Was: {row.was}
                </Typography>
              )}
            </>
          )}
        </FilterGridDetail>
      )}
    />
  );
}
