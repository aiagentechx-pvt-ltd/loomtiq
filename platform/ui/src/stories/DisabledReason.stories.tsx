import type { Meta, StoryObj } from '@storybook/react-vite';
import { DisabledReason } from '../components/disabled-reason';

const meta = {
  title: 'DisabledReason',
  component: DisabledReason,
} satisfies Meta<typeof DisabledReason>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Secondary: Story = {
  args: {
    reason: 'Post to ledger needs a confirmed receipt.',
    children: 'Post to ledger',
  },
};

export const Primary: Story = {
  args: {
    primary: true,
    reason: 'Mark loaded unlocks when all four checks are done.',
    children: 'Mark loaded',
  },
};

export const IssueGatePass: Story = {
  args: {
    primary: true,
    reason: 'Issue gate pass needs every check done and a seal on the truck.',
    children: 'Issue gate pass',
  },
};

export const Danger: Story = {
  args: {
    danger: true,
    reason: 'Rejecting a vehicle cannot be recorded yet.',
    children: 'Reject vehicle',
  },
};
