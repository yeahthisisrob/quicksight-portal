import { Button, Typography } from '@mui/material';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { SidePanel } from './SidePanel';

const meta: Meta<typeof SidePanel> = {
  title: 'Design System/SidePanel',
  component: SidePanel,
  parameters: {
    docs: {
      description: {
        component:
          'One row of a list, opened beside it. Medium for one thing and its details; wide for a comparison across several places.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof SidePanel>;

function Demo({ width }: { width: 'medium' | 'wide' }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open the panel</Button>
      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title="order_id"
        subtitle="From sales.orders"
        width={width}
      >
        <Typography variant="body2">Natural key of the order.</Typography>
      </SidePanel>
    </>
  );
}

export const Medium: Story = { render: () => <Demo width="medium" /> };
export const Wide: Story = { render: () => <Demo width="wide" /> };
