import type { Meta, StoryObj } from '@storybook/react-vite';
import { integrationSampleIds } from './integration-sample';
import { MemoryIntegrationApi } from './memory-integration-api';
import { RunsScreen } from './runs-screen';

const meta = {
  title: 'Integration/Sync runs',
  component: RunsScreen,
  args: { api: new MemoryIntegrationApi({ withSampleConnections: true }), canAct: true },
} satisfies Meta<typeof RunsScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OpenErrors: Story = {};

export const NoErrors: Story = {
  args: { connectionId: integrationSampleIds.healthyConnection },
};

/** A user who may look at the queue but not act on it. */
export const ViewOnly: Story = { args: { canAct: false } };
