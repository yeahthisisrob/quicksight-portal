/**
 * CatalogExplorer - the catalog as one list whose grain changes. Every
 * table the portal knows of, joined from the metadata sync, the SMUS export
 * and the QuickSight export, seen as projects, databases, tables, the
 * columns datasets expose, or the datasets themselves.
 *
 * On top, the line a table travels: known, published in SMUS, read by a
 * dataset, on a dashboard. Each step is a filter (this far or further) and
 * says how well described what reaches it is. Under it, one filter bar:
 * the picks (a project, a database, a dataset) hold when the grain changes,
 * and a rollup row clicked is the same as picking it and stepping down.
 * A table or a column opens beside the list.
 */
import { CompareArrows, Sync } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  IconButton,
  LinearProgress,
  Link,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import type { GridColDef } from '@mui/x-data-grid';
import { formatDistanceToNow } from 'date-fns';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import {
  ColumnDetail,
  type ColumnKind,
  columnMatches,
  columnRows,
  useCatalogEverything,
  useCatalogUrlState,
  useColumns,
} from '@/features/data-catalog';
import {
  SURVIVORSHIP_LABEL,
  SyncTablesDialog,
  tableRows,
  useColumnStates,
  useDescriptions,
  usePickedSync,
} from '@/features/metadata-sync';

import { getApiErrorMessage } from '@/shared/api';
import {
  EmptyState,
  type FacetPicks,
  FilterGrid,
  type FunnelStep,
  FunnelStrip,
  SegmentedControl,
} from '@/shared/design-system';

import {
  type ColumnNode,
  columnFunnel,
  columnNodes,
  columnReach,
  type DatasetNode,
  DEFAULT_GRAIN,
  datasetNodes,
  type FunnelStage,
  GRAINS,
  type Grain,
  type GroupNode,
  groupNodes,
  projectOf,
  REACH,
  type Reach,
  type TableNode,
  type TableState,
  tableFunnel,
  tableNodeMatches,
  tableNodes,
} from '../model/explore';
import {
  COLUMN_COLUMNS,
  COLUMN_FACETS,
  COLUMN_KINDS,
  DATABASE_COLUMNS,
  DATABASE_FACETS,
  DATASET_COLUMNS,
  DATASET_FACETS,
  fitting,
  PROJECT_COLUMNS,
  type Sources,
  TABLE_FACETS,
  TABLE_KINDS,
  TEXT_STATE,
  tableColumns,
} from './grids';
import { TablePanel } from './TablePanel';

const OPERATIONS_SYNC = '/operations?tab=metadata-sync';
const OPERATIONS_SMUS = '/operations?tab=smus';
const SYNC_SETTINGS = '/settings?section=metadataSync';
const SMUS_SETTINGS = '/settings?section=smus';
const GRID_HEIGHT = 560;
const FUNNEL_HEIGHT = 104;
const FULL = 100;

/** The grains that need no table: what QuickSight has by itself. */
const QUICKSIGHT_GRAINS: readonly Grain[] = ['columns', 'datasets'];

const GRAIN_LABEL: Record<Grain, string> = {
  projects: 'Projects',
  databases: 'Databases',
  tables: 'Tables',
  columns: 'Columns',
  datasets: 'Datasets',
};

/** The funnel step in the URL, by name, so a link reads. */
const STAGE_NAMES = ['all', 'published', 'dataset', 'dashboard'] as const;
const stageOf = (name: string | undefined): Reach => {
  const at = STAGE_NAMES.indexOf(name as (typeof STAGE_NAMES)[number]);
  return (at < 0 ? REACH.known : at) as Reach;
};

const STEP_LABEL: Record<'tables' | 'columns', Record<Reach, string>> = {
  tables: {
    [REACH.known]: 'Tables',
    [REACH.published]: 'Published in SMUS',
    [REACH.dataset]: 'Read by a dataset',
    [REACH.dashboard]: 'On a dashboard',
  },
  columns: {
    [REACH.known]: 'Columns in the tables',
    [REACH.published]: 'In published tables',
    [REACH.dataset]: 'Exposed by a dataset',
    [REACH.dashboard]: 'On a dashboard',
  },
};

const stepsOf = (stages: readonly FunnelStage[], unit: 'tables' | 'columns'): FunnelStep<Reach>[] =>
  stages.map((stage) => ({
    value: stage.reach,
    label: STEP_LABEL[unit][stage.reach],
    count: stage.count,
    hint:
      stage.described === undefined
        ? undefined
        : `${Math.round(stage.described * FULL)}% ${unit === 'tables' ? 'of columns ' : ''}described`,
  }));

const all = () => 'all' as const;
const groupMatches = (row: GroupNode | DatasetNode, needle: string) =>
  row.name.toLowerCase().includes(needle);
const picked = (picks: FacetPicks, id: string, value: string | undefined) => {
  const chosen = picks[id];
  return !chosen?.length || (value !== undefined && chosen.includes(value));
};

export function CatalogExplorer() {
  const [url, setUrl] = useCatalogUrlState();
  const asked = GRAINS.includes(url.grain as Grain) ? (url.grain as Grain) : undefined;
  const stage = stageOf(url.stage);
  const setStage = (next: Reach | undefined) =>
    setUrl({ stage: next ? STAGE_NAMES[next] : undefined });

  const synced = useDescriptions();
  const smus = useCatalogEverything();
  // Every dataset's columns, tied to SMUS or not: the tie is a filter here, not a scope.
  const exposed = useColumns({ scope: 'all' });

  const [picks, setPicks] = useState<FacetPicks>({});
  const [text, setText] = useState(url.q ?? '');
  const [openTable, setOpenTable] = useState<string | null>(null);
  const [openColumn, setOpenColumn] = useState<string | null>(null);
  /** The tables a sync was asked for, waiting for a yes. */
  const [toSync, setToSync] = useState<{ tables: readonly TableNode[]; what: string } | null>(null);
  const pickedSync = usePickedSync();

  const assets = useMemo(() => smus.data?.assets ?? [], [smus.data]);
  const tables = useMemo(
    () => tableNodes(synced.data ? tableRows(synced.data) : [], assets),
    [synced.data, assets]
  );
  const exposedRows = useMemo(() => columnRows(exposed.data?.items ?? []), [exposed.data]);
  // What the sync says of the columns is asked only for the tables a dataset exposes columns of.
  const exposedTables = useMemo(() => {
    const listed = new Set(exposedRows.flatMap((c) => (c.smus ? [c.smus.listingId] : [])));
    return tables
      .filter((t) => t.sync && t.listingIds.some((id) => listed.has(id)))
      .map((t) => ({ database: t.database, table: t.table }));
  }, [exposedRows, tables]);
  const columnStates = useColumnStates(exposedTables);
  const columns = useMemo(() => {
    const states = new Map(
      [...(columnStates.data ?? [])].map(([name, held]) => [name.toLowerCase(), held])
    );
    return columnNodes(exposedRows, tables, states);
  }, [exposedRows, tables, columnStates.data]);
  // A rollup is of the tables the funnel step leaves, so the step means the same at every grain.
  const reaching = useMemo(() => tables.filter((t) => t.reach >= stage), [tables, stage]);
  const projects = useMemo(() => groupNodes(reaching, 'project'), [reaching]);
  const databases = useMemo(() => groupNodes(reaching, 'database'), [reaching]);
  const datasets = useMemo(() => datasetNodes(reaching, columns), [reaching, columns]);
  /** The tables the picked projects and databases leave: what the column funnel sums over. */
  const scoped = useMemo(
    () =>
      tables.filter(
        (t) => picked(picks, 'project', projectOf(t)) && picked(picks, 'database', t.database)
      ),
    [tables, picks]
  );

  // Without SageMaker Unified Studio there are no tables: what QuickSight has is still listed.
  const sources: Sources = { tables: tables.length > 0, sync: Boolean(synced.data?.builtAt) };
  const grains = sources.tables ? GRAINS : QUICKSIGHT_GRAINS;
  const grain: Grain =
    asked && grains.includes(asked) ? asked : sources.tables ? DEFAULT_GRAIN : 'columns';

  if (synced.isPending || smus.isPending) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rectangular" height={FUNNEL_HEIGHT} />
        <Skeleton variant="rectangular" height={GRID_HEIGHT} />
      </Stack>
    );
  }
  if (tables.length === 0 && columns.length === 0 && !exposed.isPending) {
    const failed = smus.error ?? synced.error;
    return failed ? (
      <Alert severity="error">{getApiErrorMessage(failed, 'The catalog could not be read')}</Alert>
    ) : (
      <EmptyState
        icon={<CompareArrows />}
        title="Nothing has been read yet"
        description="The explorer joins the tables the metadata sync covers, the assets published in SageMaker Unified Studio and the columns QuickSight datasets expose. A metadata sync preview and a SMUS export on Operations read them; neither writes anything."
        action={
          <Button component={RouterLink} to={OPERATIONS_SYNC} variant="contained">
            Open Operations
          </Button>
        }
      />
    );
  }

  /** Step down from a rollup row: pick it, and show what is under it. */
  const drill = (to: Grain, facet: string, value: string) => {
    setPicks({ ...picks, [facet]: [value] });
    setText('');
    setOpenTable(null);
    setUrl({ grain: to });
  };
  /** Ask to sync the ones of these the metadata sync covers. */
  const askSync = (rows: readonly TableNode[], what: string) =>
    setToSync({ tables: rows.filter((t) => t.sync), what });
  const syncing = pickedSync.isPending;
  /** On a rollup row: sync every table under it, without stepping down first. */
  const syncColumn = (by: 'project' | 'database'): GridColDef<GroupNode> => ({
    field: 'sync',
    headerName: '',
    width: 48,
    sortable: false,
    renderCell: ({ row }) => (
      <Tooltip title={`Sync the tables of ${row.name}`}>
        <Box component="span" sx={{ display: 'flex', alignItems: 'center', height: '100%' }}>
          <IconButton
            size="small"
            disabled={syncing || row.synced === 0}
            aria-label={`Sync the tables of ${row.name}`}
            onClick={(event) => {
              // The row's own click steps down into it.
              event.stopPropagation();
              askSync(
                reaching.filter((t) =>
                  by === 'project' ? projectOf(t) === row.name : t.database === row.name
                ),
                `tables of ${row.name}`
              );
            }}
          >
            <Sync fontSize="inherit" />
          </IconButton>
        </Box>
      </Tooltip>
    ),
  });
  const canSync = sources.sync;
  const funnel = (stages: readonly FunnelStage[], unit: 'tables' | 'columns') => (
    <FunnelStrip<Reach>
      ariaLabel={`How far the ${unit} reach`}
      // With no tables the line starts at what a dataset exposes.
      steps={stepsOf(stages, unit)
        .filter((step) => sources.tables || step.value >= REACH.dataset)
        // Descriptions come from SMUS and Glue: with neither there is no share of them to give.
        .map((step) => (sources.tables ? step : { ...step, hint: undefined }))}
      value={stage}
      onChange={setStage}
    />
  );
  const shared = {
    picks,
    onPicksChange: setPicks,
    text,
    onTextChange: setText,
    height: GRID_HEIGHT,
    testId: 'catalog-explorer-grid',
  };
  const counts: Record<Grain, number> = {
    projects: projects.length,
    databases: databases.length,
    tables: reaching.length,
    columns: columns.length,
    datasets: datasets.length,
  };
  const builtAt = synced.data?.builtAt;
  const exportedAt = smus.data?.exportedAt;
  const table = tables.find((t) => t.id === openTable) ?? null;
  const column = columns.find((c) => c.id === openColumn) ?? null;
  // One project picked says itself in the filter; its column gives the room back.
  const shownTableColumns =
    picks.project?.length === 1
      ? tableColumns(sources).filter((c) => c.field !== 'project')
      : tableColumns(sources);

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
        <SegmentedControl<Grain>
          size="small"
          ariaLabel="What one row is"
          value={grain}
          onChange={(next) => setUrl({ grain: next })}
          options={grains.map((value) => ({
            value,
            label: (
              <>
                {GRAIN_LABEL[value]}{' '}
                <Box component="span" sx={{ opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>
                  {counts[value].toLocaleString()}
                </Box>
              </>
            ),
          }))}
        />
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" color="text.secondary">
          {!sources.tables ? (
            <>
              From the QuickSight export alone.{' '}
              <Link component={RouterLink} to={SMUS_SETTINGS}>
                Connect SageMaker Unified Studio
              </Link>{' '}
              to add tables, projects and descriptions
            </>
          ) : (
            <>
              {builtAt ? (
                <>
                  Descriptions as the metadata sync found them{' '}
                  {formatDistanceToNow(new Date(builtAt), { addSuffix: true })}
                  {' · '}
                  <Link component={RouterLink} to={OPERATIONS_SYNC}>
                    read again
                  </Link>
                </>
              ) : (
                <>
                  Descriptions are not compared until the{' '}
                  <Link component={RouterLink} to={OPERATIONS_SYNC}>
                    metadata sync
                  </Link>{' '}
                  has read the tables
                </>
              )}
              {' · '}
              {exportedAt ? (
                <>SMUS export {formatDistanceToNow(new Date(exportedAt), { addSuffix: true })}</>
              ) : (
                <Link component={RouterLink} to={OPERATIONS_SMUS}>
                  no SMUS export yet
                </Link>
              )}
            </>
          )}
        </Typography>
      </Stack>

      {syncing && (
        <Box>
          <LinearProgress />
          <Typography variant="caption" color="text.secondary">
            Working through the picked tables. The list is read again when it finishes; you can keep
            looking around.
          </Typography>
        </Box>
      )}
      {grain === 'tables' && (
        <FilterGrid<TableNode, TableState>
          key="tables"
          {...shared}
          rows={tables}
          columns={shownTableColumns}
          kinds={sources.sync ? TABLE_KINDS : []}
          kindOf={(row) => row.state}
          facets={fitting(TABLE_FACETS, sources)}
          lead={{
            keep: (row) => row.reach >= stage,
            render: (rows) => funnel(tableFunnel(rows), 'tables'),
          }}
          matches={tableNodeMatches}
          placeholder="Find a table"
          noun="table"
          ariaLabel="Tables"
          actions={(rows) => {
            const count = rows.filter((t) => t.sync).length;
            return canSync && count > 0 ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<Sync />}
                disabled={syncing}
                onClick={() => askSync(rows, count === 1 ? 'table' : 'tables')}
              >
                {syncing ? 'Syncing…' : `Sync these ${count.toLocaleString()}`}
              </Button>
            ) : null;
          }}
          onRowOpen={(row) => setOpenTable(row.id)}
        />
      )}
      {grain === 'columns' && (
        <FilterGrid<ColumnNode, ColumnKind>
          key="columns"
          {...shared}
          rows={columns}
          columns={fitting(COLUMN_COLUMNS, sources)}
          kinds={sources.tables ? COLUMN_KINDS : []}
          kindOf={(row) => row.kind}
          facets={fitting(COLUMN_FACETS, sources)}
          lead={{
            keep: (row) => columnReach(row) >= stage,
            render: (rows) => funnel(columnFunnel(scoped, rows), 'columns'),
          }}
          matches={columnMatches}
          loading={exposed.isPending}
          placeholder={
            sources.tables
              ? 'Find a column, a description, a table or a dataset'
              : 'Find a column or a dataset'
          }
          noun="column"
          ariaLabel="Columns datasets expose"
          onRowOpen={(row) => setOpenColumn(row.id)}
        />
      )}
      {grain !== 'tables' && grain !== 'columns' && funnel(tableFunnel(scoped), 'tables')}
      {grain === 'projects' && (
        <FilterGrid<GroupNode, 'all'>
          key="projects"
          {...shared}
          rows={projects}
          columns={
            canSync
              ? [...PROJECT_COLUMNS, syncColumn('project')]
              : fitting(PROJECT_COLUMNS, sources)
          }
          kinds={[]}
          kindOf={all}
          matches={groupMatches}
          placeholder="Find a project"
          noun="project"
          ariaLabel="Projects"
          openHint="click a project for its tables"
          onRowOpen={(row) => drill('tables', 'project', row.name)}
        />
      )}
      {grain === 'databases' && (
        <FilterGrid<GroupNode, 'all'>
          key="databases"
          {...shared}
          rows={databases}
          columns={
            canSync
              ? [...DATABASE_COLUMNS, syncColumn('database')]
              : fitting(DATABASE_COLUMNS, sources)
          }
          kinds={[]}
          kindOf={all}
          facets={DATABASE_FACETS}
          matches={groupMatches}
          placeholder="Find a database"
          noun="database"
          ariaLabel="Databases"
          openHint="click a database for its tables"
          onRowOpen={(row) => drill('tables', 'database', row.name)}
        />
      )}
      {grain === 'datasets' && (
        <FilterGrid<DatasetNode, 'all'>
          key="datasets"
          {...shared}
          rows={datasets}
          columns={fitting(DATASET_COLUMNS, sources)}
          kinds={[]}
          kindOf={all}
          facets={fitting(DATASET_FACETS, sources)}
          matches={groupMatches}
          loading={exposed.isPending}
          placeholder="Find a dataset"
          noun="dataset"
          ariaLabel="QuickSight datasets"
          openHint="click a dataset for its columns"
          onRowOpen={(row) => drill('columns', 'dataset', row.name)}
        />
      )}

      {grain === 'tables' && synced.data?.builtAt && (
        <Typography variant="caption" color="text.secondary">
          Descriptions are written where they live, in Glue or in SageMaker Unified Studio, and the
          sync carries an edit to the other. When two places disagree:{' '}
          {SURVIVORSHIP_LABEL[synced.data.survivorship]}.{' '}
          <Link component={RouterLink} to={SYNC_SETTINGS}>
            Change the rule
          </Link>
        </Typography>
      )}

      <SyncTablesDialog
        open={toSync !== null}
        count={toSync?.tables.length ?? 0}
        what={toSync?.what ?? ''}
        writes={synced.data?.writes ?? false}
        onClose={() => setToSync(null)}
        onStart={(mode) => {
          if (toSync) {
            pickedSync.mutate({
              mode,
              tables: toSync.tables.map((t) => ({ database: t.database, table: t.table })),
            });
          }
          setToSync(null);
        }}
      />
      <TablePanel
        row={table}
        onClose={() => setOpenTable(null)}
        onOpenListing={(listingId, projectId) =>
          setUrl({
            tab: 'smus',
            asset: listingId,
            project: projectId,
            grain: undefined,
            stage: undefined,
          })
        }
        onDataset={(name) => drill('columns', 'dataset', name)}
        onColumns={() => table && drill('columns', 'table', table.name)}
      />
      <ColumnDetail
        row={column}
        extra={
          column && column.text !== 'unknown' ? (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="body2" sx={{ color: TEXT_STATE[column.text].color }}>
                In Glue and SMUS: {TEXT_STATE[column.text].label.toLowerCase()}
              </Typography>
              <Button
                size="small"
                onClick={() => {
                  setOpenColumn(null);
                  setOpenTable(column.tableId ?? null);
                }}
              >
                Compare its table place by place
              </Button>
            </Stack>
          ) : undefined
        }
        onClose={() => setOpenColumn(null)}
        onOpenField={(key) =>
          setUrl({ tab: 'calculated-fields', field: key, grain: undefined, stage: undefined })
        }
        onOpenListing={(listingId) =>
          setUrl({ tab: 'smus', asset: listingId, grain: undefined, stage: undefined })
        }
      />
    </Stack>
  );
}
