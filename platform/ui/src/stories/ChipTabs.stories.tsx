import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChipTabs } from '../components/controls';

const meta = {
  title: 'ChipTabs',
  component: ChipTabs,
  args: {
    'aria-label': 'Queue',
    active: 'ready',
    onChange: () => {},
    items: [
      { key: 'ready', label: 'Ready', count: 4 },
      { key: 'inspection', label: 'To inspection', count: 2 },
      { key: 'hold', label: 'On hold' },
    ],
  },
} satisfies Meta<typeof ChipTabs>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
/** While something is on its way: the chosen tab stays, and no tab can be chosen. */
export const Disabled: Story = { args: { disabled: true } };
