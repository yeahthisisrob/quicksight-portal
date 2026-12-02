/**
 * TableDetail - one synced table, read now, in a side panel: what waits for
 * a person, then every field with the text the portal keeps, where it came
 * from and which places do not show it yet, then the table's history. The
 * text is written where it lives, in Glue or SageMaker Unified Studio; here
 * a steward settles what the sync could not and syncs the table at once.
 */
import { Close, Sync } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { formatDistanceToNow } from 'date-fns';

import { getApiErrorMessage } from '@/shared/api';
import type {
  MetadataSyncTableDetail,
  MetadataSyncTableField,
} from '@/shared/api/modules/metadataSync';
import { StatusIndicator } from '@/shared/design-system';

import { fieldLabel, placeName } from '../lib/changes';
import { TABLE_KEY } from '../lib/scope';
import { useTableDetail } from '../model/useDescriptions';
import { ConflictRow } from './ConflictRow';

const DRAWER_WIDTH = { xs: '100vw', sm: 560, xl: 680 };
const HISTORY_SHOWN = 20;

const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true });
const sourceName = (from: string) => (from === 'resolved' ? 'a person' : placeName(from));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function Field({
  field,
  detail,
}: {
  field: MetadataSyncTableField;
  detail: MetadataSyncTableDetail;
}) {
  const disputed = detail.result.conflicts.some(
    (c) => c.key === field.key && c.field === 'description'
  );
  const labels = new Map(detail.places.map((p) => [p.side, p.kind === 'glue' ? 'Glue' : p.label]));
  const waiting = detail.result.sides
    .filter(
      (s) =>
        (s.outcome === 'would-write' || s.outcome === 'failed') &&
        s.writes.some((w) => w.key === field.key)
    )
    .map((s) => labels.get(s.side) ?? s.label);
  const kept = field.description;
  return (
    <Box sx={{ py: 1, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {field.key === TABLE_KEY ? 'The table' : field.key}
        </Typography>
        {field.businessName && (
          <Typography variant="body2" color="text.secondary">
            {field.businessName.value}
          </Typography>
        )}
      </Stack>
      {kept ? (
        <Typography variant="body2" sx={{ mt: 0.25, whiteSpace: 'pre-wrap' }}>
          {kept.value}
        </Typography>
      ) : (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
          {disputed ? 'Waiting for a pick, above' : 'Not described anywhere'}
        </Typography>
      )}
      {(kept || waiting.length > 0) && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
          {kept
            ? `From ${sourceName(kept.from)}${kept.by ? `, ${kept.by}` : ''} · ${ago(kept.at)}`
            : ''}
          {kept && waiting.length > 0 ? ' · ' : ''}
          {waiting.length > 0 ? `Not yet in ${waiting.join(', ')}` : ''}
          {kept && disputed ? ' · in dispute, above' : ''}
        </Typography>
      )}
    </Box>
  );
}

function Body({ database, table }: { database: string; table: string }) {
  const { detail, sync, pick } = useTableDetail(database, table);
  const data = detail.data;
  if (detail.isLoading) {
    return (
      <Box>
        <LinearProgress />
        <Typography variant="caption" color="text.secondary">
          Reading the table in Glue and its assets in SageMaker Unified Studio
        </Typography>
      </Box>
    );
  }
  if (detail.isError || !data) {
    return (
      <Alert severity="error">
        {getApiErrorMessage(detail.error, 'The table could not be read')}
      </Alert>
    );
  }
  const busy = pick.isPending || sync.isPending;
  const { row, result } = data;
  const problems = result.sides.filter((s) => s.outcome === 'failed' || s.outcome === 'missing');
  return (
    <Stack spacing={2.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <StatusIndicator
          type={
            row.conflicts > 0 || row.failed > 0 ? 'warning' : row.pending > 0 ? 'info' : 'success'
          }
          size="small"
        >
          {row.conflicts > 0
            ? `${row.conflicts} to settle`
            : row.failed > 0
              ? 'A place failed'
              : row.pending > 0
                ? `${row.pending} to write`
                : 'In step'}
        </StatusIndicator>
        <Typography variant="body2" color="text.secondary">
          {row.described} of {row.columns} columns described
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Tooltip
          title={
            data.writes
              ? 'Adopt its edits and write what each place is missing, now'
              : 'The stack was deployed without the sync\u2019s write access'
          }
        >
          <span>
            <Button
              size="small"
              variant="contained"
              startIcon={<Sync />}
              disabled={busy || !data.writes}
              onClick={() => sync.mutate()}
            >
              Sync this table
            </Button>
          </span>
        </Tooltip>
      </Stack>
      {busy && <LinearProgress />}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
        {data.places.map((place) => (
          <Chip
            key={place.side}
            size="small"
            variant="outlined"
            label={place.kind === 'glue' ? `Glue · ${place.label}` : `SMUS · ${place.label}`}
          />
        ))}
      </Stack>
      {problems.map((side) => (
        <Alert key={side.side} severity={side.outcome === 'failed' ? 'error' : 'warning'}>
          {side.kind === 'glue' ? 'Glue' : side.label}:{' '}
          {side.outcome === 'missing'
            ? 'not found, so nothing is read from it or written to it'
            : (side.error ?? 'failed')}
        </Alert>
      ))}
      {result.conflicts.length > 0 && (
        <Section title="Needs a person">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Two places say different things, and the sync cannot tell which is right.{' '}
            {data.writes
              ? 'Your pick is written to every place at once.'
              : 'Your pick is written on the next run.'}
          </Typography>
          <Stack spacing={2} divider={<Divider flexItem />}>
            {result.conflicts.map((conflict) => (
              <ConflictRow
                key={`${conflict.key}:${conflict.field}`}
                table={result}
                conflict={conflict}
                settled={undefined}
                busy={busy}
                onPick={(choice) => pick.mutate(choice)}
              />
            ))}
          </Stack>
        </Section>
      )}
      <Section title="What it says">
        {data.fields.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Nothing is described yet. Write a description on the table in Glue or on its asset in
            SageMaker Unified Studio, and the next pass copies it to the other.
          </Typography>
        ) : (
          data.fields.map((field) => <Field key={field.key} field={field} detail={data} />)
        )}
      </Section>
      {data.history.length > 0 && (
        <Section title="History">
          <Stack spacing={1}>
            {data.history.slice(0, HISTORY_SHOWN).map((change) => (
              <Box key={`${change.at}:${change.key}:${change.field}`}>
                <Typography variant="body2">
                  {fieldLabel(change.key, change.field)}: {change.value}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {change.from === 'resolved'
                    ? `Picked${change.by ? ` by ${change.by}` : ''}`
                    : `Adopted from ${placeName(change.from)}${change.rule ? ', by the rule' : ''}`}{' '}
                  · {ago(change.at)}
                  {change.replaced ? ` · was: ${change.replaced}` : ''}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Section>
      )}
    </Stack>
  );
}

export function TableDetail({
  open,
  onClose,
}: {
  /** The table to show; the panel is closed when absent. */
  open: { database: string; table: string } | null;
  onClose: () => void;
}) {
  return (
    <Drawer
      anchor="right"
      open={open !== null}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: DRAWER_WIDTH, p: 2.5 } } }}
    >
      {open && (
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="h3" sx={{ overflowWrap: 'anywhere' }}>
                {open.table}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {open.database}
              </Typography>
            </Box>
            <IconButton onClick={onClose} aria-label="Close">
              <Close />
            </IconButton>
          </Stack>
          <Body
            key={`${open.database}.${open.table}`}
            database={open.database}
            table={open.table}
          />
        </Stack>
      )}
    </Drawer>
  );
}
