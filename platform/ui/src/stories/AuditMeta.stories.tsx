import type { Meta, StoryObj } from '@storybook/react-vite';
import { AuditMeta } from '../components/states';

const meta = { title: 'AuditMeta', component: AuditMeta } satisfies Meta<typeof AuditMeta>;
export default meta;
type Story = StoryObj<typeof meta>;
const base = { createdBy: 'Demo Manager', createdAt: '2026-03-12T02:32:00.000Z', version: 7 };
export const Person: Story = {
  args: { ...base, updatedBy: 'Demo Manager', updatedAt: '2026-10-26T03:44:00.000Z' },
};
export const Integration: Story = {
  args: { ...base, updatedBy: 'Sync integration', updatedAt: '2026-10-26T03:44:00.000Z' },
};
export const ViewHistory: Story = {
  args: {
    ...base,
    updatedBy: 'Demo Manager',
    updatedAt: '2026-10-26T03:44:00.000Z',
    onHistory: () => undefined,
  },
};
export const Compact: Story = {
  args: {
    ...base,
    updatedBy: 'Demo Manager',
    updatedAt: '2026-10-26T03:44:00.000Z',
    compact: true,
  },
};
