/**
 * CompareTable - one table's text side by side: a row per field, a column
 * per place it lives (Glue, each SageMaker Unified Studio asset), and what
 * the portal keeps. A cell that shows something else is marked and set
 * against the kept text word for word; a cell with nothing is marked too.
 * By default only the fields the places do not agree on are listed, what
 * needs a look first; they can be put by what changed last instead.
 */
import {
  Box,
  FormControlLabel,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { formatDistanceToNow } from 'date-fns';
import { useMemo, useState } from 'react';

import type { MetadataSyncTableDetail } from '@/shared/api/modules/metadataSync';
import { pal, SegmentedControl, StatusIndicator, tint } from '@/shared/design-system';

import { placeName } from '../lib/changes';
import {
  CELL_LABEL,
  type CellState,
  type CompareCell,
  type CompareLine,
  compareLines,
  compareSummary,
  type LineOrder,
  orderLines,
} from '../lib/compare';
import { TABLE_KEY } from '../lib/scope';

const FIELD_WIDTH = 170;
const CELL_MIN = 220;
const CELL_TINT = 7;
const MARK_TINT = 24;

const TONE: Record<CellState, 'success' | 'warning' | 'error' | 'stopped'> = {
  same: 'success',
  differs: 'error',
  empty: 'warning',
  none: 'stopped',
  unread: 'stopped',
};

const sourceName = (from: string) => (from === 'resolved' ? 'a person' : placeName(from));
const words = (text: string) => text.split(/(\s+)/);
/** A word without its case or punctuation, so "Order," and "order" are one word. */
const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The cell's text with the words the kept text does not have marked. */
function Differing({ text, against }: { text: string; against?: string }) {
  const known = new Set(against ? words(against).map(bare) : []);
  if (!against) return <>{text}</>;
  return (
    <>
      {words(text).map((word, i) =>
        bare(word) && !known.has(bare(word)) ? (
          <Box
            key={i}
            component="mark"
            sx={{ bgcolor: (t) => tint(t.palette.error.main, MARK_TINT), color: 'inherit' }}
          >
            {word}
          </Box>
        ) : (
          word
        )
      )}
    </>
  );
}

function Cell({ cell, line }: { cell: CompareCell; line: CompareLine }) {
  const quiet = cell.state === 'none' || cell.state === 'unread';
  return (
    <TableCell
      sx={(theme) => ({
        verticalAlign: 'top',
        minWidth: CELL_MIN,
        bgcolor:
          cell.state === 'differs'
            ? tint(theme.palette.error.main, CELL_TINT)
            : cell.state === 'empty'
              ? tint(theme.palette.warning.main, CELL_TINT)
              : undefined,
      })}
    >
      {!quiet && cell.state !== 'same' && (
        <StatusIndicator type={TONE[cell.state]} size="small">
          {CELL_LABEL[cell.state]}
        </StatusIndicator>
      )}
      {cell.text ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {cell.state === 'differs' ? (
            <Differing text={cell.text} against={line.kept?.value} />
          ) : (
            cell.text
          )}
        </Typography>
      ) : quiet ? (
        <Typography variant="caption" color="text.secondary">
          {CELL_LABEL[cell.state]}
        </Typography>
      ) : null}
    </TableCell>
  );
}

export function CompareTable({ detail }: { detail: MetadataSyncTableDetail }) {
  const lines = useMemo(() => compareLines(detail), [detail]);
  const summary = useMemo(() => compareSummary(lines), [lines]);
  const off = summary.lines - summary.agree;
  const [all, setAll] = useState(false);
  const [order, setOrder] = useState<LineOrder>('attention');
  // Sorted by change, every field is listed: what changed last is as often one that now agrees.
  const everything = all || off === 0 || order === 'recent';
  const shown = orderLines(everything ? lines : lines.filter((l) => !l.agrees), order);
  const parts = [
    summary.different > 0 ? `${summary.different} say different things` : '',
    summary.missing > 0 ? `${summary.missing} missing in one place` : '',
    summary.undescribed > 0 ? `${summary.undescribed} described nowhere` : '',
  ].filter(Boolean);
  return (
    <Box>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1 }}>
        <StatusIndicator type={off === 0 ? 'success' : 'warning'} size="small">
          {off === 0
            ? `All ${summary.lines} fields agree in every place`
            : `${off} of ${summary.lines} fields do not agree`}
        </StatusIndicator>
        {parts.length > 0 && (
          <Typography variant="body2" color="text.secondary">
            {parts.join(' · ')}
          </Typography>
        )}
        <Box sx={{ flex: 1 }} />
        <SegmentedControl<LineOrder>
          size="small"
          ariaLabel="Order of the fields"
          value={order}
          onChange={setOrder}
          options={[
            { value: 'attention', label: 'Needs a look first' },
            { value: 'recent', label: 'Last changed first' },
            { value: 'table', label: 'Table order' },
          ]}
        />
        {off > 0 && order !== 'recent' && (
          <FormControlLabel
            control={<Switch size="small" checked={all} onChange={(_, on) => setAll(on)} />}
            label={<Typography variant="body2">Show the {summary.agree} that agree</Typography>}
          />
        )}
      </Stack>
      <Box
        sx={(theme) => ({
          overflowX: 'auto',
          border: `1px solid ${pal(theme).line.divider}`,
          borderRadius: `${theme.shape.borderRadius}px`,
        })}
      >
        <Table size="small" stickyHeader aria-label="Each field, place by place">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: FIELD_WIDTH }}>Field</TableCell>
              {detail.places.map((place) => (
                <TableCell key={place.side} sx={{ minWidth: CELL_MIN }}>
                  {place.kind === 'glue' ? 'Glue' : 'SMUS'}
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {place.label}
                  </Typography>
                </TableCell>
              ))}
              <TableCell sx={{ minWidth: CELL_MIN }}>
                The portal keeps
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  what a sync writes everywhere
                </Typography>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((line) => (
              <TableRow key={line.id}>
                <TableCell sx={{ verticalAlign: 'top', overflowWrap: 'anywhere' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {line.key === TABLE_KEY ? 'The table' : line.key}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {line.field === 'businessName' ? 'business name' : 'description'}
                  </Typography>
                </TableCell>
                {line.cells.map((cell) => (
                  <Cell key={cell.side} cell={cell} line={line} />
                ))}
                <TableCell sx={{ verticalAlign: 'top' }}>
                  {line.disputed && (
                    <StatusIndicator type="warning" size="small">
                      Waiting for a pick
                    </StatusIndicator>
                  )}
                  {line.kept ? (
                    <>
                      <Typography
                        variant="body2"
                        sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                      >
                        {line.kept.value}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        From {sourceName(line.kept.from)}
                        {line.kept.by ? `, ${line.kept.by}` : ''} ·{' '}
                        {formatDistanceToNow(new Date(line.kept.at), { addSuffix: true })}
                      </Typography>
                    </>
                  ) : (
                    !line.disputed && (
                      <Typography variant="caption" color="text.secondary">
                        Nothing yet
                      </Typography>
                    )
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}
