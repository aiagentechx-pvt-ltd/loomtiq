import type { Meta, StoryObj } from '@storybook/react-vite';
import { NotificationMenu } from '../shell/shell';

const meta = { title: 'NotificationMenu', component: NotificationMenu } satisfies Meta<
  typeof NotificationMenu
>;
export default meta;
type Story = StoryObj<typeof meta>;

const sampleRows = [
  {
    id: '1',
    title: 'Approval needed',
    subject: 'Northwind Packaging',
    at: '2026-11-01T10:00:00.000Z',
    unread: true,
    tone: 'warning' as const,
    openable: true,
  },
  {
    id: '2',
    title: 'Ticket resolved',
    subject: 'Cannot open branch',
    at: '2026-11-01T09:00:00.000Z',
    unread: false,
    tone: 'success' as const,
    openable: true,
  },
];

export const Empty: Story = { args: { unread: 0, rows: [] } };
export const TwoItems: Story = { args: { unread: 1, rows: sampleRows } };
export const UnreadCount: Story = { args: { unread: 12, rows: sampleRows } };
