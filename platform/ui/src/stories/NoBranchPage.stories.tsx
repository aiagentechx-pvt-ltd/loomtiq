import type { Meta, StoryObj } from '@storybook/react-vite';
import { NoBranchPage } from '../shell/no-branch-page';

const sent = {
  branchText: 'Riverside plant',
  sentAt: '2026-11-18T05:12:00.000Z',
};

const meta = {
  title: 'NoBranchPage',
  component: NoBranchPage,
  args: {
    employee: { name: 'Priya Nair', code: '104382' },
    state: 'never-assigned',
    onSignOut: () => undefined,
    onSend: () => undefined,
    onCheckAgain: () => undefined,
    onOpen: () => undefined,
    environment: 'Production',
    businessDate: '18/11/2026',
    version: '4.12',
    companyName: 'Demo Industries Pvt Ltd',
    supportEmail: 'admin@loomtiq.example',
  },
} satisfies Meta<typeof NoBranchPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NeverAssigned: Story = {};
export const Withdrawn: Story = {
  args: { state: 'withdrawn', lostBranch: { name: 'Riverside plant' } },
};
export const Waiting: Story = { args: { state: 'waiting', request: sent } };
export const Declined: Story = {
  args: {
    state: 'declined',
    request: {
      ...sent,
      answeredAt: '2026-11-18T05:45:00.000Z',
      deskNote: 'Processing team access starts on 23/11/2026. Request again from that date.',
    },
  },
};
export const Assigned: Story = {
  args: {
    state: 'approved',
    request: {
      ...sent,
      answeredAt: '2026-11-18T05:45:00.000Z',
      branch: { id: 'b1001', code: '1001', name: 'Riverside plant', division: 'Processing' },
    },
  },
};
