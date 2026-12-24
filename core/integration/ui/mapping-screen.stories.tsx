import type { Meta, StoryObj } from '@storybook/react-vite';
import { integrationSampleIds } from './integration-sample';
import { MappingScreen } from './mapping-screen';
import { MemoryIntegrationApi } from './memory-integration-api';

const meta = {
  title: 'Integration/Unit mapping',
  component: MappingScreen,
  args: {
    api: new MemoryIntegrationApi({ withSampleConnections: true }),
    connectionId: integrationSampleIds.healthyConnection,
    units: [
      { value: 'KGM', label: 'Kilogram' },
      { value: 'MTR', label: 'Metre' },
      { value: 'H87', label: 'Piece' },
      { value: 'LTR', label: 'Litre' },
    ],
    canSave: true,
  },
} satisfies Meta<typeof MappingScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SavedSet: Story = {};

export const NothingMapped: Story = {
  args: { connectionId: integrationSampleIds.failingConnection },
};

/** A user who may look at the mapping and check a quantity, but not change it. */
export const ViewOnly: Story = { args: { canSave: false } };
