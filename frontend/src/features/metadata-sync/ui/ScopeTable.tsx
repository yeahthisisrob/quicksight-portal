/**
 * ScopeTable - what a metadata sync pass covered, by SMUS project and then by
 * Glue database, so a person can check it reached what they picked. A
 * project picked to sync covers every table asset it owns; any other
 * project is here for its published listings only. Why a picked project
 * brought nothing is the access check's to say, live, not this report's. A database opens to the
 * tables that changed, each saying whether the text is the table's own or
 * its columns', and the places it went.
 */
import { KeyboardArrowDown, KeyboardArrowRight } from '@mui/icons-material';
import {
  Box,
  Button,
  Chip,
  Collapse,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useState } from 'react';

import type {
  MetadataSyncDatabaseGroup,
  MetadataSyncProjectGroup,
  MetadataSyncReport,
} from '@/shared/api/modules/metadataSync';
import { StatusIndicator } from '@/shared/design-system';

import { changedTables, grainOf, outcomeOf, projectTotals } from '../lib/scope';

const COLUMNS = 4;
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const placeName = (kind: string) => (kind === 'glue' ? 'Glue' : 'SMUS');

function Outcome({
  counts,
  preview,
}: {
  counts: Parameters<typeof outcomeOf>[0];
  preview: boolean;
}) {
  const { tone, label } = outcomeOf(counts, preview);
  return (
    <StatusIndicator type={tone} size="small">
      {label}
    </StatusIndicator>
  );
}

/** Changed tables listed under a database before the rest go to the changes grid. */
const TABLES_SHOWN = 25;

/** Narrows the changes grid, e.g. to one database's tables. */
type OnFilter = (text: string) => void;

function DatabaseRows({
  report,
  project,
  database,
  onFilter,
}: {
  report: MetadataSyncReport;
  project: MetadataSyncProjectGroup;
  database: MetadataSyncDatabaseGroup;
  onFilter: OnFilter;
}) {
  const preview = report.mode === 'preview';
  const changed = changedTables(report, project, database);
  const [open, setOpen] = useState(false);
  return (
    <>
      <TableRow>
        <TableCell sx={{ pl: 4 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <IconButton
              size="small"
              disabled={changed.length === 0}
              onClick={() => setOpen((o) => !o)}
              aria-label={open ? 'Hide the tables' : 'Show the tables that changed'}
              sx={{ visibility: changed.length === 0 ? 'hidden' : 'visible' }}
            >
              {open ? (
                <KeyboardArrowDown fontSize="small" />
              ) : (
                <KeyboardArrowRight fontSize="small" />
              )}
            </IconButton>
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {database.database}
            </Typography>
          </Stack>
        </TableCell>
        <TableCell align="right">{database.tables.toLocaleString()}</TableCell>
        <TableCell align="right">{database.inStep.toLocaleString()}</TableCell>
        <TableCell>
          <Outcome counts={database} preview={preview} />
          {database.writes > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {plural(database.tableWrites, 'table field')},{' '}
              {plural(database.writes - database.tableWrites, 'column field')}
            </Typography>
          )}
        </TableCell>
      </TableRow>
      {changed.length > 0 && (
        <TableRow>
          <TableCell colSpan={COLUMNS} sx={{ p: 0, borderBottom: open ? undefined : 'none' }}>
            <Collapse in={open} unmountOnExit>
              <Table size="small" aria-label={`What changed in ${database.database}`}>
                <TableBody>
                  {changed.slice(0, TABLES_SHOWN).map((table) => (
                    <TableRow key={`${table.database}.${table.table}`}>
                      <TableCell sx={{ pl: 12 }}>{table.table}</TableCell>
                      <TableCell>{grainOf(table)}</TableCell>
                      <TableCell>
                        {[
                          ...new Set(
                            table.sides
                              .filter((s) => s.writes.length > 0 || s.outcome === 'failed')
                              .map((s) => placeName(s.kind))
                          ),
                        ].join(', ') || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                  {changed.length > TABLES_SHOWN && (
                    <TableRow>
                      <TableCell colSpan={3} sx={{ pl: 12 }}>
                        <Button size="small" onClick={() => onFilter(`${database.database}.`)}>
                          {(changed.length - TABLES_SHOWN).toLocaleString()} more: show all of{' '}
                          {database.database} in the changes below
                        </Button>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Collapse>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function ProjectRows({
  report,
  project,
  onFilter,
}: {
  report: MetadataSyncReport;
  project: MetadataSyncProjectGroup;
  onFilter: OnFilter;
}) {
  const [open, setOpen] = useState(project.picked);
  const totals = projectTotals(project);
  return (
    <>
      <TableRow sx={{ bgcolor: 'action.hover' }}>
        <TableCell>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <IconButton
              size="small"
              disabled={project.databases.length === 0}
              onClick={() => setOpen((o) => !o)}
              aria-label={open ? `Hide ${project.name}` : `Show ${project.name} by database`}
            >
              {open ? (
                <KeyboardArrowDown fontSize="small" />
              ) : (
                <KeyboardArrowRight fontSize="small" />
              )}
            </IconButton>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {project.name}
            </Typography>
            <Chip
              size="small"
              color={project.picked ? 'primary' : 'default'}
              variant={project.picked ? 'filled' : 'outlined'}
              label={project.picked ? 'Synced in full' : 'Published listings'}
            />
            {project.views > 0 && (
              <Typography variant="caption" color="text.secondary">
                {plural(project.views, 'view')} follow its tables
              </Typography>
            )}
          </Stack>
        </TableCell>
        <TableCell align="right">{totals.tables.toLocaleString()}</TableCell>
        <TableCell align="right">
          {project.databases.reduce((n, d) => n + d.inStep, 0).toLocaleString()}
        </TableCell>
        <TableCell>
          <Outcome counts={totals} preview={report.mode === 'preview'} />
        </TableCell>
      </TableRow>
      {open &&
        project.databases.map((database) => (
          <DatabaseRows
            key={database.database}
            report={report}
            project={project}
            database={database}
            onFilter={onFilter}
          />
        ))}
    </>
  );
}

export function ScopeTable({
  report,
  groups,
  onFilter,
}: {
  report: MetadataSyncReport;
  groups: MetadataSyncProjectGroup[];
  onFilter: OnFilter;
}) {
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" aria-label="What the pass covered, by project">
        <TableHead>
          <TableRow>
            <TableCell>Project › database › table</TableCell>
            <TableCell align="right">Tables</TableCell>
            <TableCell align="right">In step</TableCell>
            <TableCell>{report.mode === 'preview' ? 'To do' : 'Done'}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {groups.map((project) => (
            <ProjectRows
              key={project.projectId ?? project.name}
              report={report}
              project={project}
              onFilter={onFilter}
            />
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
