/**
 * FilterGrid - a long list as a grid a person works in, the shape the job
 * log set: virtualised at a fixed height, so ten thousand rows scroll inside
 * it instead of pushing the page; filtered by kind (a row of chips, each
 * with its count: none picked shows every kind, one clicked shows only it,
 * more clicked add to it), by facet (a pick-several list of the values a
 * column holds, each with its count: a project, a database) and by text; a
 * row clicked opens its detail under the grid. The kinds, the facets and
 * the text match are the caller's; so are the columns and the detail. Every
 * count is of the rows the other filters leave, so a number is what picking
 * it would show.
 */
import { Search } from '@mui/icons-material';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  DataGrid,
  type GridColDef,
  type GridRowId,
  type GridSortModel,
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

/** A column whose values are picked from a list: rows with any picked value stay. */
export interface FilterFacet<R> {
  id: string;
  /** What the list is of, plural: "Projects", "Databases". */
  label: string;
  /** The row's value, or its values when it is under several; a row without one is under no option. */
  valueOf: (row: R) => string | readonly string[] | undefined;
  /** The options in this order, when the alphabet is not it (spans of time); the rest follow by name. */
  order?: readonly string[];
}

const valuesOf = <R,>(facet: FilterFacet<R>, row: R): readonly string[] => {
  const value = facet.valueOf(row);
  if (value === undefined) return [];
  return typeof value === 'string' ? [value] : value;
};

export type FacetPicks = Readonly<Record<string, readonly string[]>>;

interface FacetOption {
  value: string;
  count: number;
}

const FACET_MIN = 150;
const FACET_MAX = 230;
const SEARCH_MIN = 220;
const LAST = Number.MAX_SAFE_INTEGER;

/** Where an option stands in the facet's own order; past the end when it has none. */
const place = <R,>(facet: FilterFacet<R>, value: string) => {
  const at = facet.order?.indexOf(value) ?? -1;
  return at < 0 ? LAST : at;
};

/** One kind as a chip: filled when picked, its count beside its name. */
function KindChip({
  label,
  icon,
  count,
  on,
  disabled,
  onClick,
}: {
  label: string;
  icon?: ReactNode;
  count: number;
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Chip
      size="small"
      clickable
      disabled={disabled}
      onClick={onClick}
      aria-pressed={on}
      color={on ? 'primary' : 'default'}
      variant={on ? 'filled' : 'outlined'}
      icon={
        icon && !on ? (
          <Box component="span" sx={{ display: 'inline-flex', fontSize: 16, ml: 0.75 }}>
            {icon}
          </Box>
        ) : undefined
      }
      label={
        <>
          {label}{' '}
          <Box component="span" sx={{ opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>
            {count.toLocaleString()}
          </Box>
        </>
      }
    />
  );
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
  /** The kinds picked at first; none when absent, which shows every kind. */
  defaultKinds?: readonly K[];
  /** How the rows are sorted at first; in the order given when absent. A header clicked sorts by it. */
  defaultSort?: GridSortModel;
  /** Pick-several lists beside the kinds, their options read from the rows. */
  facets?: readonly FilterFacet<R>[];
  /**
   * What is picked in each facet, by its id, when the caller holds it too: a
   * pick made elsewhere (a row of another list drilled into) or one that
   * outlives this grid. A pick for a facet this grid does not have is kept
   * and not applied.
   */
  picks?: FacetPicks;
  onPicksChange?: (picks: FacetPicks) => void;
  /**
   * One more filter, drawn by the caller above the grid's own (a funnel):
   * `render` is given the rows the grid's filters leave, so its counts
   * follow them, and `keep` then says which of those stay.
   */
  lead?: { keep: (row: R) => boolean; render: (rows: readonly R[]) => ReactNode };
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
  /** What a click does, for the line under the grid, when it is not the row's details. */
  openHint?: string;
  /** Beside the filters: a follow toggle, an export. */
  toolbarEnd?: ReactNode;
  /** Beside the filters, for what acts on the rows shown: it is given them. */
  actions?: (shown: readonly R[]) => ReactNode;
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
  defaultSort,
  facets: givenFacets,
  picks: givenPicks,
  onPicksChange,
  lead,
  matches,
  placeholder,
  noun,
  ariaLabel,
  text: controlledText,
  onTextChange,
  renderDetail,
  onRowOpen,
  openHint,
  toolbarEnd,
  actions,
  loading = false,
  height = DEFAULT_HEIGHT,
  apiRef,
  testId,
}: FilterGridProps<R, K>) {
  /** The kinds picked; none is every kind. */
  const [shownKinds, setShownKinds] = useState<readonly K[]>(defaultKinds ?? []);
  const [ownText, setOwnText] = useState('');
  const text = controlledText ?? ownText;
  const setText = onTextChange ?? setOwnText;
  const [selected, setSelected] = useState<GridRowId | null>(null);

  const facets = useMemo(() => givenFacets ?? [], [givenFacets]);
  const [ownPicks, setOwnPicks] = useState<FacetPicks>({});
  const facetPicks = givenPicks ?? ownPicks;
  const setFacetPicks = onPicksChange ?? setOwnPicks;

  const needle = text.trim().toLowerCase();
  /** The rows every filter but `skip` leaves: a filter's own counts are taken without it. */
  const passing = (skip?: string) =>
    rows.filter(
      (row) =>
        (skip === 'kind' || shownKinds.length === 0 || shownKinds.includes(kindOf(row))) &&
        (!needle || matches(row, needle)) &&
        facets.every((facet) => {
          const picks = facetPicks[facet.id];
          if (facet.id === skip || !picks?.length) return true;
          return valuesOf(facet, row).some((value) => picks.includes(value));
        })
    );
  const counts = useMemo(() => {
    const out = new Map<K, number>();
    for (const row of passing('kind')) out.set(kindOf(row), (out.get(kindOf(row)) ?? 0) + 1);
    return out;
  }, [rows, kindOf, matches, needle, facets, facetPicks]);
  const beforeLead = useMemo(
    () => passing(),
    [rows, shownKinds, kindOf, matches, needle, facets, facetPicks]
  );
  const shown = useMemo(
    () => (lead ? beforeLead.filter(lead.keep) : beforeLead),
    [beforeLead, lead]
  );
  const facetOptions = useMemo(
    () =>
      new Map(
        facets.map((facet) => {
          const tally = new Map<string, number>();
          for (const row of passing(facet.id)) {
            for (const value of valuesOf(facet, row)) tally.set(value, (tally.get(value) ?? 0) + 1);
          }
          // A picked value the other filters emptied stays listed, at none, so it can be unpicked.
          for (const value of facetPicks[facet.id] ?? []) {
            if (!tally.has(value)) tally.set(value, 0);
          }
          const options: FacetOption[] = [...tally]
            .map(([value, count]) => ({ value, count }))
            .sort(
              (a, b) =>
                place(facet, a.value) - place(facet, b.value) || a.value.localeCompare(b.value)
            );
          return [facet.id, options] as const;
        })
      ),
    [rows, shownKinds, kindOf, matches, needle, facets, facetPicks]
  );
  const kindsMoved =
    shownKinds.length !== (defaultKinds?.length ?? 0) ||
    shownKinds.some((kind) => !(defaultKinds ?? []).includes(kind));
  const filtered =
    needle !== '' || kindsMoved || facets.some((facet) => (facetPicks[facet.id]?.length ?? 0) > 0);
  const picked = selected === null ? null : (rows.find((r) => r.id === selected) ?? null);
  const detail = picked && renderDetail ? renderDetail(picked) : null;
  const plural = (n: number) => `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;

  const hasFacets = facets.length > 0;
  const total = [...counts.values()].reduce((n, count) => n + count, 0);
  const toggleKind = (kind: K) =>
    setShownKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]
    );
  const kindChips = (
    <Stack
      direction="row"
      role="group"
      aria-label="Kinds shown"
      sx={{ flexWrap: 'wrap', gap: 0.75 }}
    >
      <KindChip
        label="All"
        count={total}
        on={shownKinds.length === 0}
        onClick={() => setShownKinds([])}
      />
      {kinds.map((kind) => {
        const on = shownKinds.includes(kind.value);
        const count = counts.get(kind.value) ?? 0;
        return (
          <KindChip
            key={kind.value}
            label={kind.label}
            icon={kind.icon}
            count={count}
            on={on}
            // A kind with nothing in it is not worth a click, unless it is picked and can be let go.
            disabled={count === 0 && !on}
            onClick={() => toggleKind(kind.value)}
          />
        );
      })}
    </Stack>
  );

  return (
    <Stack spacing={1} data-testid={testId}>
      {lead?.render(beforeLead)}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        {!hasFacets && kinds.length > 0 && kindChips}
        <TextField
          size="small"
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          sx={{ flex: `2 1 ${SEARCH_MIN}px`, minWidth: SEARCH_MIN }}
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
        {facets.map((facet) => {
          const options = facetOptions.get(facet.id) ?? [];
          const picks = facetPicks[facet.id] ?? [];
          return (
            <Autocomplete<FacetOption, true>
              key={facet.id}
              multiple
              size="small"
              disableCloseOnSelect
              limitTags={1}
              options={options}
              value={options.filter((o) => picks.includes(o.value))}
              onChange={(_, next) =>
                setFacetPicks({ ...facetPicks, [facet.id]: next.map((o) => o.value) })
              }
              getOptionLabel={(option) => option.value}
              isOptionEqualToValue={(a, b) => a.value === b.value}
              // The lists share the row and give way to the search; a pick stays on one line.
              sx={{
                flex: `1 1 ${FACET_MIN}px`,
                minWidth: FACET_MIN,
                maxWidth: FACET_MAX,
                '& .MuiAutocomplete-inputRoot': { flexWrap: 'nowrap' },
              }}
              renderOption={({ key, ...props }, option, { selected: on }) => (
                <Box component="li" key={key} {...props} sx={{ gap: 0.5, fontSize: '0.8125rem' }}>
                  <Checkbox size="small" checked={on} sx={{ p: 0.25 }} />
                  <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{option.value}</Box>
                  <Box sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    {option.count.toLocaleString()}
                  </Box>
                </Box>
              )}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={facet.label}
                  placeholder={picks.length ? undefined : 'All'}
                />
              )}
            />
          );
        })}
        {filtered && (
          <Button
            size="small"
            onClick={() => {
              setText('');
              // Only this grid's facets: a pick held for another list is not this one's to drop.
              setFacetPicks(
                Object.fromEntries(
                  Object.entries(facetPicks).filter(([id]) => !facets.some((f) => f.id === id))
                )
              );
              setShownKinds(defaultKinds ?? []);
            }}
          >
            Clear
          </Button>
        )}
        {toolbarEnd}
        {!hasFacets && actions?.(shown)}
      </Stack>
      {hasFacets && (kinds.length > 0 || actions) && (
        // With the lists taking the first row, what acts on the rows sits at the end of the second.
        <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>{kinds.length > 0 && kindChips}</Box>
          {actions?.(shown)}
        </Stack>
      )}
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
          initialState={defaultSort ? { sorting: { sortModel: defaultSort } } : undefined}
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
        {(renderDetail && !detail) || onRowOpen
          ? ` · ${openHint ?? `click a ${noun} for its details`}`
          : ''}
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
