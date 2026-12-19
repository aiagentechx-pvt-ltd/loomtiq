import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusChip } from '../components/controls';
import { InlineAlert } from '../components/feedback';

const meta = { title: 'InlineAlert', component: InlineAlert } satisfies Meta<typeof InlineAlert>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Success: Story = { args: { tone: 'success', title: 'Period reopened' } };
export const WithAction: Story = {
  args: {
    tone: 'info',
    title: 'Backdated entry',
    description: 'Needs approval before saving.',
    action: { label: 'Request', onClick: () => {} },
  },
};
/** A status chip at the end, as in the verified gate pass card. Its fill can match the alert's fill, so its text colour draws a 1px edge. */
export const WithEndChip: Story = {
  args: {
    tone: 'success',
    title: 'Gate pass GP-S-24118 verified',
    description: 'ASN PL-77134, 120 packages, TRK-4471',
    end: <StatusChip tone="success">{'On time'}</StatusChip>,
  },
};
