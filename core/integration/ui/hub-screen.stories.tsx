import type { Meta, StoryObj } from '@storybook/react-vite';
import { HubScreen } from './hub-screen';
import { MemoryIntegrationApi } from './memory-integration-api';

const meta = {
  title: 'Integration/Connector hub',
  component: HubScreen,
  args: {
    api: new MemoryIntegrationApi({ withSampleConnections: true }),
    onConnect: () => undefined,
    onOpenSettings: () => undefined,
    onOpenErrors: () => undefined,
  },
} satisfies Meta<typeof HubScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One healthy connection and one with open errors, and the four flow states. */
export const TwoConnections: Story = {};

/** A user who may see the counts only: no Connect, Settings or Errors button. */
export const ViewOnly: Story = {
  args: { onConnect: undefined, onOpenSettings: undefined, onOpenErrors: undefined },
};

/** No connection has been set up yet. */
export const Empty: Story = { args: { api: new MemoryIntegrationApi() } };
