/**
 * FilterGrid - a long list as a grid a person works in, the shape the job
 * log set: virtualised at a fixed height, so ten thousand rows scroll inside
 * it instead of pushing the page; filtered by kind (each with its count) and
 * by text; a row clicked opens its detail under the grid. The kinds and the
 * text match are the caller's; so are the columns and the detail.
 */
import { Search } from '@mui/icons-material';
import {
  Box,
  InputAdornment,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  DataGrid,
  type GridColDef,
  type GridRowId,
  type GridValidRowModel,
  type useGridApiRef,
} from '@mui/x-data-grid';
import { type ReactNode, useMemo, useState } from 'react';

import { pal } from '../createAppTheme';

export interface FilterKind<K extends string> {
  value: K;
  label: string;
  icon?: ReactNode;
}

const DEFAULT_HEIGHT = 420;
const ROW_HEIGHT = 32;
const HEADER_HEIGHT = 36;

export interface FilterGridProps<
  R extends GridValidRowModel & { id: GridRowId },
  K extends string,
> {
  rows: readonly R[];
  columns: GridColDef<R>[];
  kinds: readonly FilterKind<K>[];
  kindOf: (row: R) => K;
  /** The kinds shown at first; all of them when absent. */
  defaultKinds?: readonly K[];
  matches: (row: R, needle: string) => boolean;
  placeholder: string;
  /** What a row is called in the count under the grid: "line", "change". */
  noun: string;
  ariaLabel: string;
  /** The text filter, when the caller sets it too (a link elsewhere that narrows the grid). */
  text?: string;
  onTextChange?: (text: string) => void;
  /** What a clicked row opens under the grid; rows have no detail when absent or null. */
  renderDetail?: (row: R) => ReactNode;
  /** A clicked row opens somewhere of the caller's (a drawer) instead of under the grid. */
  onRowOpen?: (row: R) => void;
  /** Beside the filters: a follow toggle, an export. */
  toolbarEnd?: ReactNode;
  loading?: boolean;
  height?: number;
  apiRef?: ReturnType<typeof useGridApiRef>;
  testId?: string;
}

export function FilterGrid<R extends GridValidRowModel & { id: GridRowId }, K extends string>({
  rows,
  columns,
  kinds,
  kindOf,
  defaultKinds,
  matches,
  placeholder,
  noun,
  ariaLabel,
  text: controlledText,
  onTextChange,
  renderDetail,
  onRowOpen,
  toolbarEnd,
  loading = false,
  height = DEFAULT_HEIGHT,
  apiRef,
  testId,
}: FilterGridProps<R, K>) {
  const [shownKinds, setShownKinds] = useState<K[]>([
    ...(defaultKinds ?? kinds.map((k) => k.value)),
  ]);
  const [ownText, setOwnText] = useState('');
  const text = controlledText ?? ownText;
  const setText = onTextChange ?? setOwnText;
  const [selected, setSelected] = useState<GridRowId | null>(null);

  const counts = useMemo(() => {
    const out = new Map<K, number>();
    for (const row of rows) out.set(kindOf(row), (out.get(kindOf(row)) ?? 0) + 1);
    return out;
  }, [rows, kindOf]);
  const shown = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return rows.filter(
      (row) => shownKinds.includes(kindOf(row)) && (!needle || matches(row, needle))
    );
  }, [rows, shownKinds, kindOf, matches, text]);
  const picked = selected === null ? null : (rows.find((r) => r.id === selected) ?? null);
  const detail = picked && renderDetail ? renderDetail(picked) : null;
  const plural = (n: number) => `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;

  return (
    <Stack spacing={1} data-testid={testId}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <ToggleButtonGroup
          size="small"
          value={shownKinds}
          onChange={(_, next: K[]) => setShownKinds(next)}
          aria-label="Kinds shown"
        >
          {kinds.map((kind) => (
            <ToggleButton key={kind.value} value={kind.value} sx={{ gap: 0.5, px: 1.25 }}>
              {kind.icon}
              {kind.label}
              <Box
                component="span"
                sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
              >
                {(counts.get(kind.value) ?? 0).toLocaleString()}
              </Box>
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <TextField
          size="small"
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          sx={{ flex: 1, minWidth: 200 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
        />
        {toolbarEnd}
      </Stack>
      <Box
        sx={(theme) => ({
          height,
          '& .MuiDataGrid-root': { border: `1px solid ${pal(theme).line.divider}` },
          '& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within': { outline: 'none' },
        })}
      >
        <DataGrid<R>
          apiRef={apiRef}
          rows={shown}
          columns={columns}
          loading={loading}
          rowHeight={ROW_HEIGHT}
          columnHeaderHeight={HEADER_HEIGHT}
          density="compact"
          disableColumnMenu
          hideFooter
          onRowClick={({ row }) =>
            onRowOpen ? onRowOpen(row) : setSelected(row.id === selected ? null : row.id)
          }
          getRowClassName={({ row }) => (row.id === selected ? 'Mui-selected' : '')}
          aria-label={ariaLabel}
        />
      </Box>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {shown.length === rows.length
          ? plural(rows.length)
          : `${shown.length.toLocaleString()} of ${plural(rows.length)}`}
        {(renderDetail && !detail) || onRowOpen ? ` · click a ${noun} for its details` : ''}
      </Typography>
      {detail}
    </Stack>
  );
}

/** The panel a clicked row opens under a FilterGrid. */
export function FilterGridDetail({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <Box
      data-testid={testId}
      sx={(theme) => ({
        p: 1.5,
        maxHeight: 260,
        overflow: 'auto',
        borderRadius: `${theme.shape.borderRadius}px`,
        bgcolor: pal(theme).surface.container,
        border: `1px solid ${pal(theme).line.divider}`,
      })}
    >
      {children}
    </Box>
  );
}
