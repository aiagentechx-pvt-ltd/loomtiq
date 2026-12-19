import type { Meta, StoryObj } from '@storybook/react-vite';
import { createGateSample } from './gate-sample';
import { GateScreen } from './gate-screen';
import { MemoryGateApi } from './memory-gate-api';

const sample = createGateSample();

/** A fresh api per story, so one story's gate-ins never show in another. */
const newApi = () => new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });

const meta = {
  title: 'Purchasing/Gate screen mockup',
  component: GateScreen,
  args: {
    api: newApi(),
    expectedReceiptChoices: [sample.choice],
    loadWaiting: async () => [sample.waitingStatus],
    canRecordGateIn: true,
    canRecordGateOut: true,
  },
} satisfies Meta<typeof GateScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The frame of GRN-Gate: title, subtitle, a quiet banner slot, two columns and the on-site card. */
export const Frame: Story = { render: (args) => <GateScreen {...args} api={newApi()} /> };

/** A gate-in that did not post to the connected system: the banner names the vehicle and offers Retry now. */
export const PostingFailed: Story = {
  render: (args) => <GateScreen {...args} api={newApi()} />,
  args: {
    postingIssues: [
      {
        vehicleRef: 'TRK-4471',
        reason: 'The connected system sign-in timed out',
        failedAt: '2026-12-01T07:44:00.000Z',
      },
    ],
    onRetryPosting: () => undefined,
  },
};
