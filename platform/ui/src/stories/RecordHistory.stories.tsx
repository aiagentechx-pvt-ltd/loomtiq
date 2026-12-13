import type { Meta, StoryObj } from '@storybook/react-vite';
import { RecordHistory, type RecordHistoryRow } from '../form/record-history';

const rows: readonly RecordHistoryRow[] = [
  {
    id: '1',
    changeSetId: 'c2',
    occurredAt: '2026-12-02T09:30:00.000000Z',
    actorLabel: 'Asha Rao',
    fieldName: 'status',
    before: 'draft',
    after: 'approved',
  },
  {
    id: '2',
    changeSetId: 'c2',
    occurredAt: '2026-12-02T09:30:00.000000Z',
    actorLabel: 'Asha Rao',
    fieldName: 'owner_id',
    before: 'a1',
    after: 'b2',
  },
  {
    id: '3',
    changeSetId: 'c1',
    occurredAt: '2026-12-01T14:05:00.000000Z',
    actorLabel: 'Ben Cole',
    fieldName: 'note',
    before: null,
    after: 'First note',
  },
];

const labels: Record<string, string> = { status: 'Status', owner_id: 'Owner', note: 'Note' };

const meta = {
  title: 'RecordHistory',
  component: RecordHistory,
  args: {
    load: () => Promise.resolve({ rows, nextPageToken: null }),
    describeField: (fieldName: string) => ({
      label: labels[fieldName] ?? fieldName,
      hidesValues: fieldName.endsWith('_id'),
    }),
  },
} satisfies Meta<typeof RecordHistory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TwoChanges: Story = {};

export const Empty: Story = {
  args: { load: () => Promise.resolve({ rows: [], nextPageToken: null }) },
};
