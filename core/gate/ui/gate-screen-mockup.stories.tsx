import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { recordGateInSchema } from '@loomtiq/contracts';
import { branchPlainDate, newCommandId } from '@loomtiq/ui/form';
import {
  createGatePassSheet,
  createGateSample,
  gateSampleIds,
  gateSamplePassCode,
  gateSampleStopReasons,
  heldReceiptChoice,
} from './gate-sample';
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
    dockDoors: [],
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

/** Documents of the branch failed and wait: the banner counts them and opens the runs. */
export const BranchPostings: Story = {
  render: (args) => <GateScreen {...args} api={newApi()} />,
  args: {
    postings: { kind: 'ready', backlog: { failed: 2, pending: 5 } },
    onOpenPostings: () => undefined,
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

/** Gate out chosen: the Gate out card replaces New gate-in on the left, and it asks for a vehicle. */
export const GateOutTab: Story = {
  render: (args) => <GateScreen {...args} api={newApi()} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('radio', { name: 'Gate out' }));
  },
};

/** The full screen on Gate in: a vehicle is selected, so its Gate out card sits under the on-site table. */
export const VehicleSelected: Story = {
  render: (args) => <GateScreen {...args} api={newApi()} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'TRK-4471' }));
  },
};

const WEIGHED_VEHICLE = 'TRK-9001';

/** A fresh api with one weighed vehicle on site (gross 14,820 kg), gated in before the story starts. */
async function newWeighedApi() {
  const other = {
    expectedReceiptId: '0199b2a0-7c31-7abc-8def-210000000002',
    expectedReceiptNumber: 'ER-7702',
    supplier: sample.choice.supplier,
  };
  const api = new MemoryGateApi({ choices: [sample.choice, other] });
  const result = await api.recordGateIn({
    commandId: newCommandId(),
    businessDate: '2026-12-19',
    vehicleRef: WEIGHED_VEHICLE,
    driverName: 'Asha',
    expectedReceiptIds: [other.expectedReceiptId],
    details: {
      driverPhone: null,
      containerRef: null,
      sealRef: null,
      invoiceRef: null,
      deliveryNoteRef: null,
      grossWeight: { value: '14820', unit: 'KGM' },
      invoiceGrossWeight: null,
      checks: [],
      photoFileIds: [],
    },
  });
  if (!result.ok)
    throw new Error(`The weighed vehicle could not be gated in: ${result.failure.code}`);
  return api;
}

/** The whole screen: a pass scanned and details typed on the left, the weighed vehicle selected on the right. */
export const FullScreenGateOut: Story = {
  loaders: [async () => ({ api: await newWeighedApi() })],
  render: (args, { loaded }) => (
    <GateScreen
      {...args}
      api={loaded.api}
      weightUnits={WEIGHT_UNITS}
      weightTolerance={{ percent: '1' }}
    />
  ),
  play: async (context) => {
    await DetailsAndVariance.play?.(context);
    await userEvent.click(
      await within(context.canvasElement).findByRole('button', { name: WEIGHED_VEHICLE }),
    );
  },
};

const heldArgs = () => ({
  api: new MemoryGateApi({
    withSampleVisit: true,
    withSampleStop: true,
    now: () => new Date('2026-12-01T08:00:00.000Z'),
  }),
  expectedReceiptChoices: [sample.choice, heldReceiptChoice],
  stopReasons: gateSampleStopReasons,
  canViewStops: true,
  canHold: true,
  canTurnAway: true,
});

/** A person who may hold and turn away: the Hold vehicle card, and one vehicle held for 42 minutes. */
export const HeldVehicles: Story = { args: heldArgs() };

/** Let in pressed on the held vehicle; another receipt says that its vehicle was turned away. */
export const LetInHeldVehicle: Story = {
  args: {
    ...heldArgs(),
    expectedReceiptChoices: [
      {
        ...sample.choice,
        newestStop: {
          gateStopId: gateSampleIds.stop,
          status: 'turned_away',
          reasonCode: 'seal_broken',
          reasonLabel: 'Seal broken',
          stoppedAt: '2026-12-01T03:40:00.000Z',
          decidedAt: '2026-12-01T04:10:00.000Z',
        },
      },
      heldReceiptChoice,
    ],
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Let in TRK-5120' }),
    );
  },
};

/** A fresh api with three doors: one vehicle on Dock 1, and the sample vehicle waiting for a door. */
async function newApiWithDoors() {
  const api = new MemoryGateApi({ withSampleVisit: true, withSampleDoors: true });
  const command = recordGateInSchema.parse({
    commandId: newCommandId(),
    businessDate: '2026-12-19',
    vehicleRef: WEIGHED_VEHICLE,
    driverName: 'Asha',
    expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
    dockDoorId: gateSampleIds.dockDoor,
  });
  await api.recordGateIn(command);
  return { api, dockDoors: (await api.dockDoors({ status: 'active' })).rows };
}

/** The doors of the branch: one vehicle on a door, one that waits, and a free door for the next. */
export const DockDoors: Story = {
  loaders: [newApiWithDoors],
  render: (args, { loaded }) => (
    <GateScreen
      {...args}
      api={loaded.api}
      dockDoors={loaded.dockDoors}
      expectedReceiptChoices={[sample.choice, heldReceiptChoice]}
      canAssignDoor
    />
  ),
};

/** Assign dock pressed on the vehicle that waits: the dialog offers the free doors. */
export const AssignDock: Story = {
  ...DockDoors,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Assign dock to TRK-4471' }),
    );
  },
};
