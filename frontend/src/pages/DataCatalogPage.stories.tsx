import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  SMUS_SETTINGS_NO_PROJECTS,
  SMUS_SETTINGS_NOT_CONFIGURED,
} from '@/features/author/ui/__stories__/fixtures';
import { KEYS } from '@/features/data-catalog/ui/__stories__/fieldCatalog';
import { catalogRoutes } from '@/features/data-catalog/ui/__stories__/routes';
import { CATALOGUE, descriptionsRoutes } from '@/features/metadata-sync/ui/__stories__/fixtures';

import { AppShell } from '../../.storybook/mocks/AppShell';
import DataCatalogPage from './DataCatalogPage';

/**
 * The catalog in the app shell, API stubbed. The explorer opens by default;
 * calculated fields and the per-project SMUS assets are the other sections.
 */
const meta: Meta<typeof DataCatalogPage> = {
  title: 'Pages/Data Catalog',
  component: DataCatalogPage,
  parameters: {
    layout: 'fullscreen',
    router: { initialEntries: ['/data-catalog?project=proj-analytics-prod'] },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Explore: Story = {
  name: 'Explore (default tab)',
  parameters: { router: { initialEntries: ['/data-catalog'] } },
  render: () => (
    <AppShell path="data-catalog" routes={catalogRoutes(descriptionsRoutes(CATALOGUE))}>
      <DataCatalogPage />
    </AppShell>
  ),
};

export const CalculatedFields: Story = {
  name: 'Calculated fields',
  parameters: {
    router: {
      initialEntries: ['/data-catalog?project=proj-analytics-prod&tab=calculated-fields'],
    },
  },
  render: () => (
    <AppShell path="data-catalog" routes={catalogRoutes()}>
      <DataCatalogPage />
    </AppShell>
  ),
};

export const CalculatedFieldOpen: Story = {
  name: 'Calculated field open, from a search hit',
  parameters: {
    router: {
      initialEntries: [
        `/data-catalog?project=proj-analytics-prod&tab=calculated-fields&field=${KEYS.margin}`,
      ],
    },
  },
  render: () => (
    <AppShell path="data-catalog" routes={catalogRoutes()}>
      <DataCatalogPage />
    </AppShell>
  ),
};

export const SmusAssets: Story = {
  name: 'SMUS assets tab: one asset open',
  parameters: {
    router: {
      initialEntries: ['/data-catalog?project=proj-analytics-prod&tab=smus&asset=lst-sales-gold'],
    },
  },
  render: () => (
    <AppShell path="data-catalog" routes={catalogRoutes()}>
      <DataCatalogPage />
    </AppShell>
  ),
};

export const NotConfigured: Story = {
  name: 'Without SMUS: what QuickSight has',
  parameters: { router: { initialEntries: ['/data-catalog'] } },
  render: () => (
    <AppShell
      path="data-catalog"
      routes={catalogRoutes([
        SMUS_SETTINGS_NOT_CONFIGURED,
        {
          method: 'get',
          url: /\/data-catalog\/smus$/,
          respond: () => ({
            body: {
              success: true,
              data: {
                configured: false,
                exportedAt: null,
                projectFilter: [],
                projects: [],
                glossaryTerms: [],
                assets: [],
              },
            },
          }),
        },
      ])}
    >
      <DataCatalogPage />
    </AppShell>
  ),
};

export const NoProjectsSelected: Story = {
  name: 'SMUS connected, no projects selected',
  parameters: { router: { initialEntries: ['/data-catalog'] } },
  render: () => (
    <AppShell path="data-catalog" routes={catalogRoutes([SMUS_SETTINGS_NO_PROJECTS])}>
      <DataCatalogPage />
    </AppShell>
  ),
};
