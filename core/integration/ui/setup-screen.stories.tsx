import type { Meta, StoryObj } from '@storybook/react-vite';
import { integrationSampleIds } from './integration-sample';
import { MemoryIntegrationApi } from './memory-integration-api';
import { SetupScreen } from './setup-screen';

const meta = {
  title: 'Integration/Connection setup',
  component: SetupScreen,
  args: {
    api: new MemoryIntegrationApi({ withSampleConnections: true }),
    connectionId: integrationSampleIds.healthyConnection,
    canSave: true,
    onOpenMapping: () => undefined,
  },
} satisfies Meta<typeof SetupScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A connection that sends two of its flows. */
export const Live: Story = {};

/** A paused flow, and no unit mapping saved yet. */
export const NotMapped: Story = {
  args: { connectionId: integrationSampleIds.failingConnection },
};

export const NewConnection: Story = {
  args: { api: new MemoryIntegrationApi(), connectionId: null },
};

/** A user who may see the setup only. */
export const ViewOnly: Story = { args: { canSave: false } };
