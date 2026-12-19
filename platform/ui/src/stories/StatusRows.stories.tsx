import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusChip } from '../components/controls';
import { StatusRows } from '../components/status-rows';

const confirmSideEffectRows = [
  {
    key: 'grn',
    label: 'Receipt posted to ledger',
    detail: 'Queued · retries 3× · alerts IT',
    chip: <StatusChip tone="neutral">{'On confirm'}</StatusChip>,
  },
  {
    key: 'claim',
    label: 'Claim raised for short packages',
    chip: <StatusChip tone="neutral">{'Draft'}</StatusChip>,
  },
];

const inspectionStatusRows = [
  {
    key: 'inspector',
    label: 'Inspector — Priya M',
    chip: <StatusChip tone="success">{'Submitted'}</StatusChip>,
  },
  {
    key: 'qa',
    label: 'QA head — Dinesh R',
    detail: 'Notified',
    chip: (
      <StatusChip tone="warning" dot>
        {'Pending'}
      </StatusChip>
    ),
  },
];

const meta = { title: 'StatusRows', component: StatusRows } satisfies Meta<typeof StatusRows>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ConfirmSideEffects: Story = {
  args: { rows: confirmSideEffectRows },
};

export const WithDetail: Story = {
  args: { rows: inspectionStatusRows },
};
