import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { branchPlainDate } from '@loomtiq/ui/form';
import { createGatePassSheet, createGateSample, gateSamplePassCode } from './gate-sample';
import { GateScreen } from './gate-screen';
import { MemoryGateApi } from './memory-gate-api';

const sample = createGateSample();

/** The Storybook toolbar's default branch time zone. */
const STORY_TIME_ZONE = 'Asia/Kolkata';

/** The sample pass is for today at the branch, so its chip reads On time. */
const findSamplePass = async (code: string) =>
  code === gateSamplePassCode
    ? createGatePassSheet(branchPlainDate(new Date(), STORY_TIME_ZONE))
    : null;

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
    findGatePass: findSamplePass,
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

/** The sample pass is typed and entered, so the verified card and its chips show. */
export const ScanAPass: Story = {
  render: (args) => <GateScreen {...args} api={newApi()} />,
  play: async ({ canvasElement }) => {
    const field = await within(canvasElement).findByRole('textbox', {
      name: 'Gate pass or expected receipt',
    });
    await userEvent.type(field, `${gateSamplePassCode}{Enter}`);
  },
};
