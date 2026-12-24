import type { Meta, StoryObj } from '@storybook/react-vite';
import { integrationSampleIds } from './integration-sample';
import { MemoryIntegrationApi } from './memory-integration-api';
import { ReconcileScreen } from './reconcile-screen';

const meta = {
  title: 'Integration/Reconciliation',
  component: ReconcileScreen,
  args: { api: new MemoryIntegrationApi({ withSampleConnections: true }), canAct: true },
} satisfies Meta<typeof ReconcileScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LastCheck: Story = {};

export const NoCheckYet: Story = {
  args: { connectionId: integrationSampleIds.failingConnection },
};

/** A user who may look at the check but not run one. */
export const ViewOnly: Story = { args: { canAct: false } };
