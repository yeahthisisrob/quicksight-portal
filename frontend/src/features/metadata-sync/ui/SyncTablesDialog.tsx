/**
 * SyncTablesDialog - asked before a set of tables is synced at once: how
 * many, what a sync does to them, and the choice to only read them again.
 * A sync writes to Glue and SageMaker Unified Studio, so it is never one
 * click.
 */
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Typography,
} from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import type { MetadataSyncMode } from '@/shared/api/modules/metadataSync';

import { PICKED_MAX } from '../model/useDescriptions';

const OPERATIONS = '/operations?tab=metadata-sync';

export function SyncTablesDialog({
  open,
  count,
  what,
  writes,
  onStart,
  onClose,
}: {
  open: boolean;
  /** How many tables would be synced. */
  count: number;
  /** The set in words, after the number: "tables the filters leave", "tables of lake_00". */
  what: string;
  /** Whether the stack was deployed with the sync's write access. */
  writes: boolean;
  onStart: (mode: MetadataSyncMode) => void;
  onClose: () => void;
}) {
  const tooMany = count > PICKED_MAX;
  const many = `${count.toLocaleString()} ${what}`;
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Sync {many}?</DialogTitle>
      <DialogContent>
        {tooMany ? (
          <Alert severity="info">
            That is more than the {PICKED_MAX.toLocaleString()} one picked sync takes. Narrow the
            list, or run a sync over everything from{' '}
            <Link component={RouterLink} to={OPERATIONS}>
              Operations
            </Link>
            .
          </Alert>
        ) : (
          <>
            <Typography variant="body2">
              Each table is read in Glue and in SageMaker Unified Studio now. An edit made in one
              place is adopted and written to the other, and text a place is missing is put there.
            </Typography>
            <Typography variant="body2" sx={{ mt: 1 }}>
              A field two places disagree on is left alone until someone picks. Reading them again
              writes nothing and brings this list up to date.
            </Typography>
            {!writes && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                The stack was deployed without the sync's write access, so the tables can be read
                again but not synced.
              </Alert>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button disabled={tooMany} onClick={() => onStart('preview')}>
          Only read them again
        </Button>
        <Button variant="contained" disabled={tooMany || !writes} onClick={() => onStart('run')}>
          Sync {count.toLocaleString()}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
