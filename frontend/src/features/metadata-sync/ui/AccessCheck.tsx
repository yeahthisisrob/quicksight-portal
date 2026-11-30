/**
 * AccessCheck - whether the portal's role may do what the sync needs, for
 * everything in scope, checked before a pass rather than learned from one:
 * the stack's write access, a seat in each project picked, and per database
 * Lake Formation's DESCRIBE (read) and ALTER (write). What is missing comes
 * with what to run; the grants are a data lake admin's to make.
 */
import { Refresh } from '@mui/icons-material';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { UseQueryResult } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';

import { getApiErrorMessage } from '@/shared/api';
import type { MetadataSyncAccess } from '@/shared/api/modules/metadataSync';
import { CommandBlock, StatusIndicator } from '@/shared/design-system';

import { ACCESS_TONE, accessSummary, ungranted, unseenProjects } from '../lib/access';

function Answer({ value, why }: { value: keyof typeof ACCESS_TONE; why?: string }) {
  const tone = ACCESS_TONE[value];
  return (
    <span title={why}>
      <StatusIndicator type={tone.type} size="small">
        {tone.label}
      </StatusIndicator>
    </span>
  );
}

function Fixes({ access }: { access: MetadataSyncAccess }) {
  const unseen = unseenProjects(access);
  const grants = ungranted(access);
  return (
    <>
      {!access.writesDeployed && (
        <Alert severity="warning">
          <AlertTitle>Writing is not deployed</AlertTitle>A preview works, but a run is refused
          until the stack grants the role write access. On the machine you deploy from, add{' '}
          <code>"metadataSync": true</code> to <code>infrastructure/cdk/cdk.context.json</code>,
          then deploy.
          <Box sx={{ mt: 1 }}>
            <CommandBlock label="Deploy" lines={['just deploy']} copyLabel="Copy the command" />
          </Box>
        </Alert>
      )}
      {unseen.length > 0 && (
        <Alert severity="warning">
          <AlertTitle>The role cannot see into {unseen.map((p) => p.name).join(', ')}</AlertTitle>
          {unseen.find((p) => p.problem)?.problem ??
            'No table assets were found. DataZone shows a project only to its members, so the role needs a contributor seat in each. An admin of the SMUS domain runs:'}
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            {access.seatCommand && (
              <CommandBlock
                label="From this repository"
                lines={[access.seatCommand]}
                copyLabel="Copy the command"
              />
            )}
            <CommandBlock
              label="Or add this role to each project in SMUS, as a contributor"
              lines={[access.role]}
              copyLabel="Copy the role"
            />
          </Stack>
        </Alert>
      )}
      {grants.length > 0 && (
        <Alert severity="warning">
          <AlertTitle>
            Lake Formation grants needed on {grants.length} database{grants.length === 1 ? '' : 's'}
          </AlertTitle>
          A data lake admin runs one of these once, with their own credentials. It grants the role
          DESCRIBE and ALTER on every table in each database, including tables added later. No
          SELECT: the sync never reads a row.
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <CommandBlock
              label="From this repository"
              lines={access.commands}
              copyLabel="Copy the just command"
            />
            <CommandBlock
              label="With the AWS CLI, from anywhere"
              lines={access.awsCli}
              copyLabel="Copy the AWS CLI commands"
            />
          </Stack>
        </Alert>
      )}
    </>
  );
}

export function AccessCheck({ query }: { query: UseQueryResult<MetadataSyncAccess> }) {
  const access = query.data;
  const summary = access ? accessSummary(access) : null;
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="subtitle2" color="text.secondary">
          Access
        </Typography>
        {summary && !query.isFetching && (
          <StatusIndicator type={summary.tone} size="small">
            {summary.label}
          </StatusIndicator>
        )}
        <Box sx={{ flex: 1 }} />
        {access && (
          <Typography variant="caption" color="text.secondary">
            Checked {formatDistanceToNow(new Date(access.checkedAt), { addSuffix: true })}
          </Typography>
        )}
        <Button
          size="small"
          startIcon={<Refresh />}
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          Check again
        </Button>
      </Stack>
      {query.isFetching && (
        <Box>
          <LinearProgress />
          <Typography variant="caption" color="text.secondary">
            Asking DataZone, Glue and Lake Formation what the role may do
          </Typography>
        </Box>
      )}
      {query.isError && (
        <Alert severity="error">
          {getApiErrorMessage(query.error, 'The access could not be checked')}
        </Alert>
      )}
      {access && !query.isFetching && (
        <>
          <Fixes access={access} />
          {access.databases.length > 0 && (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label="What the role may do, by database">
                <TableHead>
                  <TableRow>
                    <TableCell>Database</TableCell>
                    <TableCell>Projects</TableCell>
                    <TableCell align="right">Tables</TableCell>
                    <TableCell>Read (DESCRIBE)</TableCell>
                    <TableCell>Write (ALTER)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {access.databases.map((d) => (
                    <TableRow key={`${d.catalog ?? ''}|${d.database}`}>
                      <TableCell sx={{ overflowWrap: 'anywhere' }}>
                        {d.database}
                        {d.missing.length > 0 && (
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ display: 'block' }}
                          >
                            Not yet: {d.missing.join(', ')}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>{d.projects.join(', ') || '—'}</TableCell>
                      <TableCell align="right">{d.tables.toLocaleString()}</TableCell>
                      <TableCell>
                        <Answer value={d.read} why={d.error} />
                      </TableCell>
                      <TableCell>
                        <Answer value={d.write} why={d.error} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </>
      )}
    </Stack>
  );
}
