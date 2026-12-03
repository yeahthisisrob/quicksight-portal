import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { FunnelStrip } from './FunnelStrip';

const meta: Meta<typeof FunnelStrip> = {
  title: 'Design System/FunnelStrip',
  component: FunnelStrip,
  parameters: {
    docs: {
      description: {
        component:
          'Steps that each hold the next, as tiles that narrow. A step clicked filters to what gets that far or further; the first step, or the picked one again, lets go.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof FunnelStrip>;

function Demo() {
  const [value, setValue] = useState<number | undefined>();
  return (
    <FunnelStrip<number>
      ariaLabel="How far the tables reach"
      value={value}
      onChange={setValue}
      steps={[
        { value: 0, label: 'Tables', count: 20_140, hint: '41% of columns described' },
        { value: 1, label: 'Published', count: 3_210, hint: '68% of columns described' },
        { value: 2, label: 'Read by a dataset', count: 612, hint: '81% of columns described' },
        { value: 3, label: 'On a dashboard', count: 140, hint: '92% of columns described' },
      ]}
    />
  );
}

export const Narrowing: Story = { render: () => <Demo /> };
