import type { Meta, StoryObj } from '@storybook/react-vite';

import { catalogRoutes } from '@/features/data-catalog/ui/__stories__/routes';
import {
  CATALOGUE,
  CATALOGUE_EMPTY,
  CATALOGUE_MANY,
  descriptionsRoutes,
} from '@/features/metadata-sync/ui/__stories__/fixtures';

import type { MetadataSyncCatalogue } from '@/shared/api/modules/metadataSync';

import { type MockRoute, useMockApi } from '../../../../.storybook/mocks/api';
import { CatalogExplorer } from './CatalogExplorer';

const HOUR_MS = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString();
const row = (
  database: string,
  table: string,
  over: Partial<MetadataSyncCatalogue['tables'][number]> = {}
): MetadataSyncCatalogue['tables'][number] => ({
  database,
  table,
  projectId: 'proj-pipeline',
  columns: 9,
  described: 9,
  tableDescribed: true,
  conflicts: 0,
  pending: 0,
  failed: 0,
  places: 2,
  inGlue: 9,
  inSmus: 9,
  differ: 0,
  ...over,
});

/** The synced tables, with the ones the SMUS export publishes among them, so the lines join. */
const withPublished = (catalogue: MetadataSyncCatalogue): MetadataSyncCatalogue => ({
  ...catalogue,
  tables: [
    row('published_sales', 'sales_gold', {
      described: 7,
      pending: 2,
      differ: 2,
      lastChange: { at: ago(5), from: 'smus', fields: 2 },
    }),
    row('published_sales', 'customer_dim', { columns: 6, described: 6, inGlue: 6, inSmus: 6 }),
    row('published_finance', 'revenue_targets', {
      columns: 4,
      described: 1,
      inGlue: 1,
      inSmus: 1,
      lastChange: { at: ago(24 * 9), from: 'glue', fields: 1 },
    }),
    ...catalogue.tables,
  ],
});

function Harness({ routes }: { routes: MockRoute[] }) {
  useMockApi(routes);
  return <CatalogExplorer />;
}

const meta: Meta = {
  title: 'Widgets/Catalog Explorer',
  component: CatalogExplorer,
  parameters: {
    layout: 'padded',
    router: { initialEntries: ['/data-catalog'] },
    docs: {
      description: {
        component:
          'The catalog as one list whose grain changes: projects, databases, tables, the columns datasets expose, datasets. The funnel on top is the line a table travels, from the lake to a dashboard, and each step filters.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** A picked sync that is queued and done at the next look. */
const PICKED_SYNC: MockRoute[] = [
  {
    method: 'post',
    url: '/metadata-sync/sync',
    respond: () => ({
      status: 202,
      body: { success: true, data: { jobId: 'picked-1', status: 'queued', message: 'Queued' } },
    }),
  },
  {
    method: 'get',
    url: /\/jobs\/picked-1$/,
    respond: () => ({
      body: {
        success: true,
        data: {
          jobId: 'picked-1',
          jobType: 'metadata-sync',
          status: 'completed',
          progress: 100,
          message: 'Synced the picked tables: 2 tables, 1 edit adopted, 6 fields written',
          startTime: new Date().toISOString(),
        },
      },
    }),
  },
];

/** What the sync says of the columns of the published tables a dataset reads. */
const COLUMN_STATES: MockRoute = {
  method: 'post',
  url: '/metadata-sync/columns',
  respond: () => ({
    body: {
      success: true,
      data: {
        tables: [
          {
            database: 'published_sales',
            table: 'sales_gold',
            columns: {
              order_id: 'step',
              revenue: 'differs',
              cost: 'missing',
              order_date: 'step',
              status: 'conflict',
              customer_id: 'step',
              tenure_days: 'none',
            },
          },
          {
            database: 'published_finance',
            table: 'revenue_targets',
            columns: { target_revenue: 'missing', fiscal_period: 'none' },
          },
        ],
      },
    },
  }),
};

const routes = (catalogue: MetadataSyncCatalogue) =>
  catalogRoutes([...PICKED_SYNC, COLUMN_STATES, ...descriptionsRoutes(catalogue)]);

export const Tables: Story = {
  render: () => <Harness routes={routes(withPublished(CATALOGUE))} />,
};

export const Columns: Story = {
  parameters: { router: { initialEntries: ['/data-catalog?grain=columns'] } },
  render: () => <Harness routes={routes(withPublished(CATALOGUE))} />,
};

export const Projects: Story = {
  parameters: { router: { initialEntries: ['/data-catalog?grain=projects'] } },
  render: () => <Harness routes={routes(withPublished(CATALOGUE))} />,
};

export const Datasets: Story = {
  parameters: { router: { initialEntries: ['/data-catalog?grain=datasets'] } },
  render: () => <Harness routes={routes(withPublished(CATALOGUE))} />,
};

/** A whole lake: thousands of tables, a few published, fewer read. */
export const WholeLake: Story = {
  render: () => <Harness routes={routes(withPublished(CATALOGUE_MANY))} />,
};

/** No metadata sync pass yet: the published tables and the columns still list. */
export const NoSyncPassYet: Story = {
  render: () => <Harness routes={routes(CATALOGUE_EMPTY)} />,
};

/** SageMaker Unified Studio not connected: the columns and datasets QuickSight has, and no more. */
export const WithoutSmus: Story = {
  render: () => (
    <Harness
      routes={[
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
        ...routes(CATALOGUE_EMPTY),
      ]}
    />
  ),
};
