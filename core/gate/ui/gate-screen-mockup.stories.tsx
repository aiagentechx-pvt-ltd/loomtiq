import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { branchPlainDate } from '@loomtiq/ui/form';
import { createGatePassSheet, createGateSample, gateSamplePassCode } from './gate-sample';
import { GateScreen } from './gate-screen';
import { MemoryGateApi } from './memory-gate-api';

const sample = createGateSample();

/** The Storybook toolbar's default branch time zone. */
const STORY_TIME_ZONE = 'Asia/Kolkata';

const SAMPLE_SEAL = 'SL-220931';

/** Mass units the host will pass once it wires the weight fields. */
const WEIGHT_UNITS = [
  { value: 'KGM', label: 'kg' },
  { value: 'TNE', label: 't' },
];

/** The sample pass is for today at the branch, so its chip reads On time. */
const findSamplePass = async (code: string) =>
  code === gateSamplePassCode
    ? createGatePassSheet(branchPlainDate(new Date(), STORY_TIME_ZONE), SAMPLE_SEAL)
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

/** Details typed with both weights: the seal matches the pass and the variance line shows +60 kg (+0.4%). */
export const DetailsAndVariance: Story = {
  render: (args) => (
    <GateScreen
      {...args}
      api={newApi()}
      weightUnits={WEIGHT_UNITS}
      weightTolerance={{ percent: '1' }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const scan = await canvas.findByRole('textbox', { name: 'Gate pass or expected receipt' });
    await userEvent.type(scan, `${gateSamplePassCode}{Enter}`);
    await userEvent.type(await canvas.findByRole('textbox', { name: /^Driver phone/ }), '555 0142');
    await userEvent.type(canvas.getByRole('textbox', { name: /^Container no\./ }), 'MSKU1234567');
    await userEvent.type(canvas.getByRole('textbox', { name: /^Seal no\./ }), SAMPLE_SEAL);
    await userEvent.type(canvas.getByRole('textbox', { name: /^Invoice no\./ }), 'INV-77');
    await userEvent.type(canvas.getByRole('textbox', { name: /^Gross weight/ }), '14820');
    await userEvent.type(canvas.getByRole('textbox', { name: /^Invoice gross weight/ }), '14760');
  },
};
