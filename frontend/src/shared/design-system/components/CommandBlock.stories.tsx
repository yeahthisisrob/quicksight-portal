import type { Meta, StoryObj } from '@storybook/react-vite';

import { CommandBlock } from './CommandBlock';

const meta: Meta<typeof CommandBlock> = {
  title: 'Design System/CommandBlock',
  component: CommandBlock,
};
export default meta;

export const Grant: StoryObj<typeof CommandBlock> = {
  args: {
    label: 'From this repository',
    copyLabel: 'Copy the just command',
    lines: ['just metadata-sync-grant "raw_sales,stg_sales"'],
  },
};
