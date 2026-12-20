import type { Meta, StoryObj } from '@storybook/react-vite';
import { Steps } from '../components/steps';

const receivingSteps = [
  { key: 'gate', label: 'Gate in', state: 'done' },
  { key: 'scan', label: 'Unload and scan', state: 'current' },
  { key: 'putaway', label: 'Putaway', state: 'waiting' },
] as const;

const packingSteps = [
  { key: 'choose', label: 'Choose POs', state: 'done' },
  { key: 'packages', label: 'Packages by PO line & item', state: 'current' },
  { key: 'labels', label: 'Labels', state: 'waiting' },
  { key: 'load', label: 'Load vehicle', state: 'waiting' },
  { key: 'gate', label: 'Gate pass', state: 'waiting' },
] as const;

const meta = {
  title: 'Steps',
  component: Steps,
  args: { steps: [...receivingSteps] },
} satisfies Meta<typeof Steps>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Markers: Story = {};

export const PillsInProgress: Story = {
  args: { look: 'pills', steps: [...packingSteps] },
};

export const PillsAllWaiting: Story = {
  args: {
    look: 'pills',
    steps: packingSteps.map((step) => ({ ...step, state: 'waiting' as const })),
  },
};

const NARROW_CONTAINER_WIDTH = 560;

const discrepancySteps = [
  { key: 'gate', label: 'Gate in', state: 'done' },
  { key: 'unload', label: 'Unload and scan', state: 'done' },
  { key: 'count', label: 'Count and weigh', state: 'done' },
  { key: 'resolve', label: 'Resolve discrepancies', state: 'current' },
  { key: 'putaway', label: 'Putaway', state: 'waiting' },
] as const;

export const PillsNarrow: Story = {
  args: { look: 'pills', steps: [...discrepancySteps] },
  decorators: [
    (StoryComponent) => (
      <div style={{ width: NARROW_CONTAINER_WIDTH }}>
        <StoryComponent />
      </div>
    ),
  ],
};
