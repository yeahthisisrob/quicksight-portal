/**
 * PastPasses - the previews and runs before the last, each in a line: when,
 * who started it and what it came to, so a change in the numbers has a date.
 */
import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { format } from 'date-fns';

import type { MetadataSyncRunSummary } from '@/shared/api/modules/metadataSync';

/** Shown at once; the store keeps more than a card needs. */
const SHOWN = 10;

export function PastPasses({ runs }: { runs: MetadataSyncRunSummary[] }) {
  if (runs.length === 0) return null;
  const n = (value: number) => value.toLocaleString();
  return (
    <Box>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>
        Past passes
      </Typography>
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" aria-label="Past previews and runs">
          <TableHead>
            <TableRow>
              <TableCell>When</TableCell>
              <TableCell>Pass</TableCell>
              <TableCell>Started by</TableCell>
              <TableCell align="right">Tables</TableCell>
              <TableCell align="right">Adopted</TableCell>
              <TableCell align="right">Written</TableCell>
              <TableCell align="right">Conflicts</TableCell>
              <TableCell align="right">Failed</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {runs.slice(0, SHOWN).map((run) => (
              <TableRow key={`${run.mode}:${run.finishedAt}`}>
                <TableCell>{format(new Date(run.finishedAt), 'MMM d, HH:mm')}</TableCell>
                <TableCell>
                  {run.mode === 'run' ? 'Run' : 'Preview'}
                  {run.picked ? ', picked tables' : ''}
                </TableCell>
                <TableCell>{run.startedBy ?? 'Schedule'}</TableCell>
                <TableCell align="right">{n(run.totals.tables)}</TableCell>
                <TableCell align="right">{n(run.totals.adoptions)}</TableCell>
                <TableCell align="right">
                  {run.mode === 'run' ? n(run.totals.writes) : `${n(run.totals.writes)} to write`}
                </TableCell>
                <TableCell align="right">{n(run.totals.conflicts)}</TableCell>
                <TableCell align="right">{n(run.totals.failed)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}
