/**
 * SyncScope - what the metadata sync covers, before any pass runs, and
 * where to change it. The sync has its own scope, apart from what the
 * portal reads: the projects picked to sync, every table each one owns,
 * and, when switched on, the portal's own published listings; and who
 * settles a field two places disagree on. When the
 * access check has run, each picked project says how many tables the role
 * found in it, and one it found nothing in is marked.
 */
import { Edit, WarningAmber } from '@mui/icons-material';
import { Box, Button, Chip, Link, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import type { MetadataSyncAccess, MetadataSyncScope } from '@/shared/api/modules/metadataSync';

import { SURVIVORSHIP_LABEL } from '../lib/catalogue';

const SET_BY_DEPLOYMENT = 'Set by the deployment. Saving a choice in Settings replaces it.';
const SYNC_SETTINGS = '/settings?section=metadataSync';

function Row({
  title,
  children,
  note,
  action,
}: {
  title: string;
  children: ReactNode;
  note?: ReactNode;
  action: ReactNode;
}) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ alignItems: { sm: 'flex-start' }, py: 1.25, borderTop: 1, borderColor: 'divider' }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2">{title}</Typography>
        <Box sx={{ mt: 0.75 }}>{children}</Box>
        {note && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            {note}
          </Typography>
        )}
      </Box>
      <Box sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' } }}>{action}</Box>
    </Stack>
  );
}

const EditButton = ({ label }: { label: string }) => (
  <Button
    component={RouterLink}
    to={SYNC_SETTINGS}
    size="small"
    variant="outlined"
    startIcon={<Edit />}
  >
    {label}
  </Button>
);

const names = (projects: MetadataSyncScope['listings']) => projects.map((p) => p.name).join(', ');

export function SyncScope({
  scope,
  access,
}: {
  scope: MetadataSyncScope;
  access?: MetadataSyncAccess;
}) {
  const found = new Map(access?.projects.filter((p) => p.picked).map((p) => [p.projectId, p]));
  return (
    <Box>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>
        What's synced
      </Typography>
      <Row
        title="Projects to sync: every table each one owns"
        note={scope.projectsFrom === 'env' ? SET_BY_DEPLOYMENT : undefined}
        action={<EditButton label={scope.projects.length ? 'Edit projects' : 'Pick projects'} />}
      >
        {scope.projects.length > 0 ? (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {scope.projects.map((p) => {
              const seen = found.get(p.id);
              const blind = seen && (seen.assets === 0 || seen.problem);
              return (
                <Chip
                  key={p.id}
                  size="small"
                  title={p.id}
                  color={blind ? 'warning' : 'default'}
                  variant={blind ? 'outlined' : 'filled'}
                  icon={blind ? <WarningAmber /> : undefined}
                  label={seen ? `${p.name} · ${seen.assets.toLocaleString()} tables` : p.name}
                />
              );
            })}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">
            None yet. Pick the projects whose tables you want kept in step, usually the ones that
            produce them.
          </Typography>
        )}
      </Row>
      <Row
        title="The portal's published listings"
        note={
          scope.includeListings ? (
            <>
              The projects the portal reads, set apart from the sync under{' '}
              <Link component={RouterLink} to="/settings?section=smus">
                Settings › SMUS
              </Link>
              .{scope.listingsFrom === 'env' ? ` ${SET_BY_DEPLOYMENT}` : ''}
            </>
          ) : undefined
        }
        action={<EditButton label="Edit" />}
      >
        <Typography
          variant="body2"
          color={scope.includeListings ? 'text.primary' : 'text.secondary'}
        >
          {scope.includeListings
            ? `Included: ${scope.listings.length ? names(scope.listings) : 'every project the portal reads'}`
            : 'Not included'}
        </Typography>
      </Row>
      {scope.survivorship && (
        <Row
          title="When two places disagree"
          note={
            <>
              {scope.survivorship === 'steward'
                ? 'Nothing is written for that field until someone picks, under '
                : 'The other place is written over. What the rule cannot decide waits under '}
              <Link component={RouterLink} to="/data-catalog?tab=descriptions">
                Data catalog › Descriptions
              </Link>
              .{scope.survivorshipFrom === 'env' ? ` ${SET_BY_DEPLOYMENT}` : ''}
            </>
          }
          action={<EditButton label="Edit" />}
        >
          <Typography variant="body2">{SURVIVORSHIP_LABEL[scope.survivorship]}</Typography>
        </Row>
      )}
    </Box>
  );
}
