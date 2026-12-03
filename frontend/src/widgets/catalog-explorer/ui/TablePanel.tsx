/**
 * TablePanel - one table, opened beside the explorer: how far it reaches
 * (the SMUS asset it is published as, the datasets that read it, the
 * dashboards on those), then its descriptions place by place, where a
 * steward settles what the sync could not.
 */
import { OpenInNew } from '@mui/icons-material';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { TableDescriptions } from '@/features/metadata-sync';

import { KeyValuePairs, SidePanel } from '@/shared/design-system';

import type { TableNode } from '../model/explore';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function Body({
  row,
  onOpenListing,
  onDataset,
  onColumns,
}: {
  row: TableNode;
  onOpenListing: (listingId: string, projectId?: string) => void;
  onDataset: (name: string) => void;
  onColumns: () => void;
}) {
  const asset = row.asset;
  return (
    <Stack spacing={2.5}>
      {asset?.description && (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {asset.description}
        </Typography>
      )}
      <KeyValuePairs
        columns={4}
        items={[
          { label: 'Project', value: row.project },
          { label: 'Columns', value: row.columns.toLocaleString() },
          {
            label: 'Published in SMUS',
            value: asset ? asset.name : 'No',
            info: 'Whether the last SMUS export found it published as an asset',
          },
          { label: 'Dashboards', value: row.dashboards.toLocaleString() },
        ]}
      />
      {asset && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Button
            size="small"
            variant="outlined"
            onClick={() => onOpenListing(asset.listingId, asset.projectId)}
          >
            Open the asset in full
          </Button>
          {asset.url && (
            <Button
              size="small"
              href={asset.url}
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNew />}
            >
              Open in SMUS
            </Button>
          )}
          {asset.glossaryTerms.map((term) => (
            <Chip key={term.name} size="small" label={term.name} />
          ))}
        </Stack>
      )}
      <Section
        title={
          row.datasetCount === 0
            ? 'Read by no QuickSight dataset'
            : `Read by ${row.datasetCount.toLocaleString()} QuickSight dataset${row.datasetCount === 1 ? '' : 's'}`
        }
      >
        {row.datasetCount > 0 && (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
            {row.datasets.map((name) => (
              <Chip
                key={name}
                size="small"
                variant="outlined"
                clickable
                onClick={() => onDataset(name)}
                label={name}
              />
            ))}
            <Button size="small" onClick={onColumns}>
              Its columns in QuickSight
            </Button>
          </Stack>
        )}
      </Section>
      <Section title="Descriptions">
        {row.sync ? (
          <TableDescriptions database={row.database} table={row.table} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            The metadata sync does not cover this table, so its descriptions are not compared here.
            Add its project to the sync under Settings to keep Glue and SageMaker Unified Studio in
            step for it.
          </Typography>
        )}
      </Section>
    </Stack>
  );
}

export function TablePanel({
  row,
  onClose,
  onOpenListing,
  onDataset,
  onColumns,
}: {
  /** The table to show; the panel is closed when absent. */
  row: TableNode | null;
  onClose: () => void;
  onOpenListing: (listingId: string, projectId?: string) => void;
  /** A dataset that reads it was picked: the caller shows that dataset's columns. */
  onDataset: (name: string) => void;
  /** The caller shows the columns QuickSight exposes from this table. */
  onColumns: () => void;
}) {
  return (
    <SidePanel
      open={row !== null}
      onClose={onClose}
      title={row?.table}
      subtitle={row?.database}
      width="wide"
      testId="table-panel"
    >
      {row && (
        <Body
          key={row.id}
          row={row}
          onOpenListing={onOpenListing}
          onDataset={onDataset}
          onColumns={onColumns}
        />
      )}
    </SidePanel>
  );
}
