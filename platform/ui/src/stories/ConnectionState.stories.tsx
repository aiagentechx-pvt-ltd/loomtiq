import type { Meta, StoryObj } from '@storybook/react-vite';
import { UiKitProvider } from '../provider/ui-provider';
import { ConnectionStatusChip, OfflineConnectionBanner } from '../shell/connection-state';

const meta: Meta<typeof ConnectionStatusChip> = {
  title: 'ConnectionState',
  component: ConnectionStatusChip,
  decorators: [
    (Story) => (
      <UiKitProvider>
        <Story />
      </UiKitProvider>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  render: () => (
    <>
      <ConnectionStatusChip online={false} queued={4} />
      <OfflineConnectionBanner queued={4} />
    </>
  ),
};

export const Sending: Story = {
  args: { online: true, queued: 2 },
};

export const Online: Story = {
  args: { online: true, queued: 0 },
};
