import type { Meta, StoryObj } from '@storybook/react-vite';

import { MockedApi } from '../../../../.storybook/mocks/api';
import {
  CATALOGUE,
  CATALOGUE_EMPTY,
  CATALOGUE_MANY,
  descriptionsRoutes,
} from './__stories__/fixtures';
import { DescriptionsView } from './DescriptionsView';

const meta: Meta<typeof DescriptionsView> = {
  title: 'Features/Metadata sync/DescriptionsView',
  component: DescriptionsView,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Data catalog › Descriptions: every table the metadata sync covers as the last pass found it, how much of each is described, and first the ones that need a person. A table clicked opens beside the list: its conflicts to settle (keep one place, or write your own), each field with where its text came from, its history, and a sync of that one table.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** One table to settle, some to write, some never described. Click a row to open it. */
export const Tables: Story = {
  render: () => (
    <MockedApi routes={descriptionsRoutes(CATALOGUE)}>
      <DescriptionsView />
    </MockedApi>
  ),
};

/** A whole lake: thousands of tables scroll inside the grid, filtered by kind or by name. */
export const ManyTables: Story = {
  render: () => (
    <MockedApi routes={descriptionsRoutes(CATALOGUE_MANY)}>
      <DescriptionsView />
    </MockedApi>
  ),
};

export const NoPassYet: Story = {
  render: () => (
    <MockedApi routes={descriptionsRoutes(CATALOGUE_EMPTY)}>
      <DescriptionsView />
    </MockedApi>
  ),
};
