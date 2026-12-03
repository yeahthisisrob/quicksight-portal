/**
 * ColumnDetail - one column, opened beside the list: what SageMaker Unified
 * Studio says about it, every dataset that exposes it, how much it is used
 * and the calculated fields that read it. The list shows counts; the names
 * behind them are here.
 */
import { OpenInNew } from '@mui/icons-material';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { KeyValuePairs, SidePanel, StatusIndicator } from '@/shared/design-system';

import { type ColumnKind, type ColumnRow, describeColumnTie } from '../../model/columnRows';

const TIE: Record<ColumnKind, { type: 'success' | 'warning' | 'stopped'; label: string }> = {
  matched: { type: 'success', label: 'Matched to a SMUS column' },
  unnamed: { type: 'warning', label: 'Its SMUS table does not name it' },
  outside: { type: 'stopped', label: 'No SMUS table' },
};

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
  extra,
  onOpenField,
  onOpenListing,
}: {
  row: ColumnRow;
  extra?: ReactNode;
  onOpenField: (key: string) => void;
  onOpenListing: (listingId: string) => void;
}) {
  const smus = row.smus;
  const smusType = smus?.columnType?.toLowerCase();
  return (
    <Stack spacing={2.5}>
      <Box>
        <StatusIndicator type={TIE[row.kind].type} size="small">
          {TIE[row.kind].label}
        </StatusIndicator>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {describeColumnTie(row)}
        </Typography>
      </Box>
      {extra}
      <Section title="Description">
        {row.description ? (
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {row.description}
          </Typography>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {smus
              ? 'None in SageMaker Unified Studio yet.'
              : 'Descriptions come from SageMaker Unified Studio, and no table there matched.'}
          </Typography>
        )}
        {smus && smus.glossaryTerms.length > 0 && (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
            {smus.glossaryTerms.map((term) => (
              <Chip key={term} size="small" label={term} />
            ))}
          </Stack>
        )}
      </Section>
      <KeyValuePairs
        columns={3}
        items={[
          { label: 'Type in QuickSight', value: row.type },
          // QuickSight and Glue rarely spell a type the same way, so both are shown.
          { label: 'Type in SMUS', value: smusType },
          { label: 'SMUS project', value: smus?.projectName },
          { label: 'Dashboards', value: row.dashboards.toLocaleString() },
          { label: 'Analyses', value: row.analyses.toLocaleString() },
          { label: 'Visuals', value: row.visuals.toLocaleString() },
        ]}
      />
      {smus && (
        <Stack direction="row" spacing={1}>
          <Button size="small" variant="outlined" onClick={() => onOpenListing(smus.listingId)}>
            Open {smus.name} in the catalog
          </Button>
          {smus.url && (
            <Button
              size="small"
              href={smus.url}
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNew />}
            >
              Open in SMUS
            </Button>
          )}
        </Stack>
      )}
      <Section
        title={`In ${row.datasetCount.toLocaleString()} dataset${row.datasetCount === 1 ? '' : 's'}`}
      >
        <Box component="ul" sx={{ m: 0, pl: 2.5, columns: row.datasetCount > 8 ? 2 : 1 }}>
          {row.datasets.map((dataset) => (
            <Typography key={dataset.id} component="li" variant="body2">
              {dataset.name}
              {dataset.listing && dataset.listing.name !== smus?.name && (
                <Typography component="span" variant="caption" color="text.secondary">
                  {' '}
                  · {dataset.listing.name}
                </Typography>
              )}
            </Typography>
          ))}
        </Box>
      </Section>
      <Section title="Read by calculated fields">
        {row.usedByCalculated.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            None.
          </Typography>
        ) : (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
            {row.usedByCalculated.map((calc) => (
              <Chip
                key={calc.key}
                size="small"
                clickable
                onClick={() => onOpenField(calc.key)}
                label={calc.name}
                sx={{ fontFamily: 'monospace' }}
              />
            ))}
          </Stack>
        )}
      </Section>
    </Stack>
  );
}

export function ColumnDetail({
  row,
  extra,
  onClose,
  onOpenField,
  onOpenListing,
}: {
  /** The column to show; the panel is closed when absent. */
  row: ColumnRow | null;
  /** More of the caller's about the column, under how it ties to SMUS. */
  extra?: ReactNode;
  onClose: () => void;
  onOpenField: (key: string) => void;
  onOpenListing: (listingId: string) => void;
}) {
  return (
    <SidePanel
      open={row !== null}
      onClose={onClose}
      title={
        <Box component="span" sx={{ fontFamily: 'monospace' }}>
          {row?.name}
        </Box>
      }
      subtitle={row?.table ? `From ${row.table}` : undefined}
      testId="column-detail"
    >
      {row && (
        <Body row={row} extra={extra} onOpenField={onOpenField} onOpenListing={onOpenListing} />
      )}
    </SidePanel>
  );
}
