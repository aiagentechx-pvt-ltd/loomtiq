import type { Meta, StoryObj } from '@storybook/react-vite';
import { ActivityList } from '../components/activity-list';

const rows = [
  {
    key: '1',
    text: 'Scanned R-0074',
    actor: 'Ravi',
    at: '2026-12-16T10:41:00.000Z',
  },
  {
    key: '2',
    text: 'Flagged R-0073 length',
    actor: 'Ravi',
    at: '2026-12-16T10:39:00.000Z',
  },
  {
    key: '3',
    text: 'Unloading resumed',
    at: '2026-12-16T10:12:00.000Z',
  },
] as const;

const meta = {
  title: 'ActivityList',
  component: ActivityList,
  args: { rows: [...rows] },
} satisfies Meta<typeof ActivityList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithRows: Story = {};

export const WithLoadMore: Story = {
  args: {
    nextPageToken: '20',
    isLoadingMore: false,
    onLoadMore: () => undefined,
  },
};

export const Empty: Story = {
  args: { rows: [] },
};
