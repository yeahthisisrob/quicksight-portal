import type { Meta, StoryObj } from '@storybook/react-vite';

import { MockedApi } from '../../../../.storybook/mocks/api';
import {
  ACCESS_READY,
  metadataSyncRoutes,
  STATUS_IN_STEP,
  STATUS_MANY_CHANGES,
  STATUS_NEEDS_SMUS,
  STATUS_NEVER_RUN,
  STATUS_NO_PRODUCERS,
  STATUS_OFF,
  STATUS_PREVIEWED,
  STATUS_REFUSED,
} from './__stories__/fixtures';
import { MetadataSyncPanel } from './MetadataSyncPanel';

const meta: Meta<typeof MetadataSyncPanel> = {
  title: 'Features/Metadata sync/MetadataSyncPanel',
  component: MetadataSyncPanel,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'The Metadata sync card on Operations: table and column descriptions kept the same in Glue and SageMaker Unified Studio. A preview writes nothing; a run adopts edits and copies them; a field two places disagree on waits for a pick. Off until Settings turns it on.',
      },
    },
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 960 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

/** A preview with edits to adopt, fields to write and one conflict to settle. */
export const Previewed: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_PREVIEWED)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

export const InStep: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_IN_STEP)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

/** Grants not finished: refusals are grouped by what is missing, each with its fix. */
export const WriteRefused: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_REFUSED)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

export const NeverRun: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_NEVER_RUN)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

/** Nothing picked to sync in full yet, and the export's projects come from the deployment. */
export const NoProducers: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_NO_PRODUCERS)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

/** Every project seen into, every database granted: ready to run. */
export const Ready: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_IN_STEP, { access: ACCESS_READY })}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

/** Thousands of changes scroll inside the card; a database's long list hands off to the grid. */
export const ManyChanges: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_MANY_CHANGES)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

export const TurnedOff: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_OFF)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

export const NeedsSmus: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_NEEDS_SMUS)}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};

export const StatusUnavailable: Story = {
  render: () => (
    <MockedApi routes={metadataSyncRoutes(STATUS_OFF, { statusError: 'Bucket unreachable' })}>
      <MetadataSyncPanel />
    </MockedApi>
  ),
};
