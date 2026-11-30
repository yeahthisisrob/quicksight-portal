/**
 * SyncScope - what the metadata sync covers, before any pass runs, and where
 * to change it: the producer projects whose every table is synced, and the
 * projects the SMUS export reads published listings from. Each opens its own
 * section of Settings.
 */
import { Edit } from '@mui/icons-material';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import type { MetadataSyncStatus } from '@/shared/api/modules/metadataSync';

type Scope = NonNullable<MetadataSyncStatus['scope']>;
type Source = Scope['producersFrom'];

/** Where a list is set, in words, when it is not simply saved in Settings. */
const FROM: Record<Source, string | null> = {
  stored: null,
  env: 'Set by the deployment. Saving a choice in Settings replaces it.',
  default: null,
};

function ScopeRow({
  title,
  projects,
  empty,
  from,
  section,
  action,
}: {
  title: string;
  projects: Scope['producers'];
  empty: string;
  from: Source;
  section: string;
  action: string;
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ alignItems: { sm: 'flex-start' }, py: 1.25, borderTop: 1, borderColor: 'divider' }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2">{title}</Typography>
        {projects.length > 0 ? (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 0.75 }}>
            {projects.map((p) => (
              <Chip key={p.id} size="small" label={p.name} title={p.id} />
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {empty}
          </Typography>
        )}
        {FROM[from] && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            {FROM[from]}
          </Typography>
        )}
      </Box>
      <Button
        component={RouterLink}
        to={`/settings?section=${section}`}
        size="small"
        variant="outlined"
        startIcon={<Edit />}
        sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' } }}
      >
        {action}
      </Button>
    </Stack>
  );
}

export function SyncScope({ scope }: { scope: Scope }) {
  return (
    <Box>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>
        What's synced
      </Typography>
      <ScopeRow
        title="Producer projects: every table they own, published or not"
        projects={scope.producers}
        empty="None picked. Pick the projects that own your tables to sync them in full."
        from={scope.producersFrom}
        section="metadataSync"
        action={scope.producers.length > 0 ? 'Change producers' : 'Pick producers'}
      />
      <ScopeRow
        title="Published listings from"
        projects={scope.listings}
        empty="Every project in the domain."
        from={scope.listingsFrom}
        section="smus"
        action="Change"
      />
    </Box>
  );
}
