import type { Meta, StoryObj } from '@storybook/react-vite';
import { Tabs } from '../components/controls';

const meta = {
  title: 'Tabs',
  component: Tabs,
  args: {
    'aria-label': 'View',
    active: 'mine',
    onChange: () => {},
    items: [
      { key: 'open', label: 'All open' },
      { key: 'mine', label: 'Needs my approval' },
      { key: 'done', label: 'Done' },
    ],
  },
} satisfies Meta<typeof Tabs>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
/** A tab with a reason cannot be chosen, and shows the reason on hover and focus. */
export const TurnedOff: Story = {
  args: {
    items: [
      { key: 'open', label: 'All open', disabledReason: 'Open to supervisors only.' },
      { key: 'mine', label: 'Needs my approval' },
      { key: 'done', label: 'Done' },
    ],
  },
};
