/**
 * ConflictRow - one field two places disagree on, and a button to keep what
 * each says (or what the portal kept), or to write something better than
 * either. Nothing is written for it until a person picks; the pick is then
 * written everywhere.
 */
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import type {
  MetadataSyncConflict,
  MetadataSyncResolveRequest,
  MetadataSyncTableResult,
} from '@/shared/api/modules/metadataSync';

import { fieldLabel, placeName } from '../lib/changes';

/** A long description is shown cut; the whole text is in the title. */
const TEXT_MAX = 140;
const cut = (text: string) => (text.length <= TEXT_MAX ? text : `${text.slice(0, TEXT_MAX - 1)}…`);

export function ConflictRow({
  table,
  conflict,
  settled,
  busy,
  onPick,
}: {
  table: MetadataSyncTableResult;
  conflict: MetadataSyncConflict;
  settled: string | undefined;
  busy: boolean;
  onPick: (pick: MetadataSyncResolveRequest) => void;
}) {
  const [own, setOwn] = useState('');
  const pick = (value: string) =>
    onPick({
      database: table.database,
      table: table.table,
      key: conflict.key,
      field: conflict.field,
      value,
      sides: conflict.sides,
    });
  const choices = [
    ...Object.entries(conflict.sides).map(([side, value]) => ({ from: placeName(side), value })),
    ...(conflict.kept ? [{ from: 'the portal', value: conflict.kept }] : []),
  ];
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {table.database}.{table.table}: {fieldLabel(conflict.key, conflict.field)}
      </Typography>
      {settled !== undefined ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Settled: {cut(settled)}
        </Typography>
      ) : (
        <Stack spacing={1} sx={{ mt: 1 }}>
          {choices.map((choice) => (
            <Stack
              key={`${choice.from}:${choice.value}`}
              direction="row"
              spacing={1.5}
              sx={{ alignItems: 'flex-start' }}
            >
              <Button
                size="small"
                variant="outlined"
                disabled={busy}
                sx={{ flexShrink: 0 }}
                onClick={() => pick(choice.value)}
              >
                Keep what {choice.from} says
              </Button>
              <Typography variant="body2" title={choice.value} sx={{ minWidth: 0, pt: 0.5 }}>
                {cut(choice.value)}
              </Typography>
            </Stack>
          ))}
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            <Button
              size="small"
              variant="outlined"
              disabled={busy || !own.trim()}
              sx={{ flexShrink: 0 }}
              onClick={() => pick(own.trim())}
            >
              Keep your own
            </Button>
            <TextField
              size="small"
              fullWidth
              multiline
              maxRows={4}
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              placeholder="Or write what it should say"
              slotProps={{ htmlInput: { 'aria-label': 'Your own text' } }}
            />
          </Stack>
        </Stack>
      )}
    </Box>
  );
}
