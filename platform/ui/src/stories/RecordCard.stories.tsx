import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button, StatusChip } from '../components/controls';
import { RecordCard } from '../components/record-card';

const meta = { title: 'RecordCard', component: RecordCard } satisfies Meta<typeof RecordCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Queued: Story = {
  args: {
    title: 'INS-4-0981',
    status: <StatusChip tone="warning">{'Cut in 2 days'}</StatusChip>,
    facts: [
      { key: 'kind', label: 'Kind', value: '4-point · Lot L-2292' },
      { key: 'party', label: 'Party', value: 'Laurel Weaves · BPO-3391' },
      { key: 'move', label: 'Movement', value: 'Pallet PAL-0191 · forklift' },
    ],
  },
};

export const NeedsAction: Story = {
  args: {
    title: 'INS-4-0977',
    status: <StatusChip tone="error">{'Overdue 6 h'}</StatusChip>,
    facts: [
      { key: 'kind', label: 'Kind', value: '4-point · Lot L-2291 · 6 packages' },
      { key: 'where', label: 'Where', value: 'Meridian Stores · zone INS-Z1' },
    ],
    actions: <Button primary>{'Start'}</Button>,
  },
};

export const LinkedTitle: Story = {
  args: {
    title: 'Main site · Unit P03',
    subtitle: 'Adapter: browser automation',
    href: '#settings',
    status: <StatusChip tone="warning">{'Degraded'}</StatusChip>,
    facts: [
      { key: 'in', label: 'Inward, 24 h', value: '1,537 · 7 failed' },
      { key: 'out', label: 'Outward, 24 h', value: '69 · 7 failed' },
    ],
    actions: (
      <>
        <Button>{'Settings'}</Button>
        <Button>{'Errors (14)'}</Button>
      </>
    ),
  },
};

const gridQueuedTitle = 'INS-T-0412';
const gridDecideTitle = 'Lot L-2292';

export const InGrid = {
  render: () => (
    <div className="lq-card-grid">
      <RecordCard
        title={gridQueuedTitle}
        status={<StatusChip tone="neutral">{'Due Thu'}</StatusChip>}
        facts={[
          { key: 'kind', label: 'Kind', value: 'Trims AQL 2.5' },
          { key: 'qty', label: 'Quantity', value: '30 boxes' },
        ]}
      />
      <RecordCard
        title={gridDecideTitle}
        status={<StatusChip tone="warning">{'2 packages failed'}</StatusChip>}
        facts={[
          { key: 'state', label: 'Tests', value: 'All complete' },
          { key: 'hint', label: 'Suggestion', value: 'Partial release' },
        ]}
        actions={<Button primary>{'Decide'}</Button>}
      />
    </div>
  ),
};
