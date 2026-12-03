/**
 * The catalog under one header. The explorer comes first: every table,
 * column and dataset in one list whose grain changes, which the page hands
 * in because it joins what several features know. Then calculated fields
 * (what SMUS does not have) and the per-project SMUS assets, each asset in
 * full. The templates the organisation standardises live in the Author
 * Studio. The open section (listed on the left, like Settings and
 * Operations) and the filters live in the URL.
 */
import { CloudSync } from '@mui/icons-material';
import { Alert, AlertTitle, Box, Button, Stack } from '@mui/material';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { getApiErrorMessage } from '@/shared/api';
import { EmptyState, PageHeader, SectionNav } from '@/shared/design-system';

import { useCatalogProjects, useCatalogUrlState } from '../lib/useCatalog';
import {
  ALL_PROJECTS,
  type CatalogTab,
  DEFAULT_CATALOG_TAB,
  pickProject,
  scopeFor,
} from '../model/catalogState';
import { CatalogPage } from './CatalogPage';
import { CalculatedFieldsView } from './calculated-fields/CalculatedFieldsView';
import { ProjectSelect } from './ProjectSelect';

const SECTIONS: Array<{ id: CatalogTab; label: string }> = [
  { id: 'calculated-fields', label: 'Calculated fields' },
  { id: 'smus', label: 'SMUS assets' },
];

function NoExport() {
  return (
    <EmptyState
      icon={<CloudSync />}
      title="No SMUS export yet"
      description="The catalog is tied to the SMUS export, and none has run. Run one from Operations; it sweeps the selected projects' published assets once and stores them."
      action={
        <Button component={RouterLink} to="/operations?tab=smus" variant="contained">
          Open Operations
        </Button>
      }
    />
  );
}

export function CatalogTabsPage({
  initialTab,
  explore,
}: {
  /** Stories only; the URL is the source of truth otherwise. */
  initialTab?: CatalogTab;
  /**
   * The Explore section, which joins what several features know (the
   * tables the metadata sync covers, the SMUS assets, the QuickSight
   * columns); the page hands it in. It is listed, and opens first, only
   * when it is given.
   */
  explore?: ReactNode;
}) {
  const [url, setUrl] = useCatalogUrlState();
  const asked: CatalogTab = url.tab ?? initialTab ?? (explore ? 'explore' : DEFAULT_CATALOG_TAB);
  const tab: CatalogTab = asked === 'explore' && !explore ? DEFAULT_CATALOG_TAB : asked;
  const sections = explore ? [{ id: 'explore' as const, label: 'Explore' }, ...SECTIONS] : SECTIONS;
  const [search, setSearch] = useState(url.q ?? '');
  const [outsideCount, setOutsideCount] = useState<number | undefined>();

  const projects = useCatalogProjects();
  // Calculated fields are QuickSight's own; only the SMUS tab is bound to
  // one project, so the others span every project by default.
  const spansProjects = tab !== 'smus';
  // The SMUS tab falls back to a project without writing it down, so leaving
  // that tab does not leave the field-first tabs scoped to it.
  // The picker's value is a scope as much as a project: every selected
  // project, one of them, or the datasets no listing claimed.
  const picked = useMemo(() => scopeFor(url.project), [url.project]);
  const smusProject = useMemo(
    () => pickProject(projects.data?.projects ?? [], url.project),
    [projects.data, url.project]
  );
  useEffect(() => {
    if ((url.q ?? '') !== search) setUrl({ q: search });
    // The URL follows the box, not the other way round, so typing stays smooth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const configured = projects.data?.configured ?? true;
  // Without SMUS no dataset is tied to a listing, so the SMUS scope would list nothing.
  const scope = configured ? picked.scope : 'all';
  const projectId = configured ? picked.projectId : undefined;
  const projectOptions = projects.data?.projects ?? [];

  const openListing = (listingId: string) => setUrl({ tab: 'smus', asset: listingId });

  let body: React.ReactNode;
  if (tab === 'explore') {
    body = explore;
  } else if (projects.isError) {
    body = (
      <Alert severity="error">
        <AlertTitle>The catalog could not be loaded</AlertTitle>
        {getApiErrorMessage(projects.error, 'Unknown error')}
      </Alert>
    );
  } else if (projects.data && !configured && tab === 'smus') {
    body = (
      <EmptyState
        title="SageMaker Unified Studio is not configured"
        description="The SMUS assets tab is built from the assets published in your SMUS domain. Set the domain id, region and the projects to read from in Settings. Calculated fields and columns come from the QuickSight export and are on the other tabs either way."
        action={
          <Button component={RouterLink} to="/settings" variant="contained">
            Open Settings
          </Button>
        }
      />
    );
  } else if (projects.data && !projects.data.exportedAt && tab === 'smus') {
    body = <NoExport />;
  } else if (tab === 'smus') {
    body = <CatalogPage embedded />;
  } else {
    body = (
      <CalculatedFieldsView
        projectId={projectId}
        scope={scope}
        onOutsideCount={setOutsideCount}
        search={search}
        onSearch={setSearch}
        conflictsOnly={url.conflicts === '1'}
        onConflictsOnly={(on) => setUrl({ conflicts: on ? '1' : undefined })}
        selectedKey={url.field}
        onSelect={(key) => setUrl({ field: key })}
        onOpenListing={openListing}
      />
    );
  }

  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        title="Data catalog"
        description="Every table, column and dataset in one place, from the lake to the dashboards that read it; and what SMUS does not have: every calculated field, its lineage and its conflicts."
        actions={
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
            {configured && projectOptions.length > 0 && tab !== 'explore' && (
              <ProjectSelect
                projects={projectOptions}
                allowAll={spansProjects}
                outsideCount={outsideCount}
                value={spansProjects ? (url.project ?? ALL_PROJECTS) : smusProject?.id}
                onChange={(id) =>
                  setUrl({ project: id, asset: undefined, term: undefined, field: undefined })
                }
                disabled={projects.isLoading}
              />
            )}
          </Stack>
        }
      />
      <SectionNav<CatalogTab>
        sections={sections}
        value={tab}
        onChange={(next) => {
          setSearch('');
          setUrl({
            tab: next,
            grain: undefined,
            stage: undefined,
            q: undefined,
            field: undefined,
            conflicts: undefined,
          });
        }}
        ariaLabel="Catalog sections"
      >
        {body}
      </SectionNav>
    </Box>
  );
}
