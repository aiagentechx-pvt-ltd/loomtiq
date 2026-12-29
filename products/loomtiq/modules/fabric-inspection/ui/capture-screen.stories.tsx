import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { captureErrors } from '@loomtiq/contracts';
import type { CaptureOutcome } from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleOfThree, sampleRequestId, SampleCaptureApi } from './capture.sample';

const sampleBusinessDate = '2026-12-01';
const firstUnitId = '0199b2a0-7c31-7abc-8def-0a0000000000';

/** The answer of a command the sample must accept; a refusal stops the story with the server's message. */
async function accepted(pending: Promise<CaptureOutcome>): Promise<void> {
  const outcome = await pending;
  if (!outcome.ok) throw new Error(`The sample capture was refused: ${outcome.failure.message}`);
}

/** The first roll has its length, its width and two defects, so its live result and its defects table are filled. */
async function recordFirstRoll(api: SampleCaptureApi): Promise<void> {
  const envelope = () => ({
    commandId: newCommandId(),
    businessDate: sampleBusinessDate,
    inspectionUnitId: firstUnitId,
  });
  await accepted(
    api.recordResult({
      ...envelope(),
      characteristicCode: 'actual_length',
      value: { value: '120.000', unit: 'MTR' },
    }),
  );
  await accepted(
    api.recordResult({
      ...envelope(),
      characteristicCode: 'cuttable_width',
      value: { value: '56.500', unit: 'INH' },
    }),
  );
  await accepted(
    api.recordDefect({
      ...envelope(),
      defectCode: 'slub',
      severityClass: 'points_2',
      along: { value: '12.000', unit: 'MTR' },
      zone: 'left',
    }),
  );
  await accepted(
    api.recordDefect({
      ...envelope(),
      defectCode: 'hole',
      severityClass: 'points_4',
      along: { value: '64.500', unit: 'MTR' },
      zone: 'middle',
    }),
  );
}

/** The first roll as above, and finished, so the dialog has a roll to count. */
async function finishFirstRoll(api: SampleCaptureApi): Promise<void> {
  await recordFirstRoll(api);
  await accepted(
    api.finishUnit({
      commandId: newCommandId(),
      businessDate: sampleBusinessDate,
      inspectionUnitId: firstUnitId,
    }),
  );
}

interface FreshCaptureScreenProps {
  canCapture: boolean;
  refuseDefects?: boolean;
  touch?: boolean;
  /** The inspection was started with a sampling plan. */
  sampled?: boolean;
  /** Fills the server stand-in before the screen reads it. */
  seed?: (api: SampleCaptureApi) => Promise<void>;
}

/** Each render gets its own server stand-in, so a reading made in one story never leaks into another. */
function FreshCaptureScreen({ seed, ...props }: FreshCaptureScreenProps) {
  const [api] = useState(() => {
    const sample = new SampleCaptureApi('Roll', props.sampled ? sampleOfThree : null);
    if (props.refuseDefects) sample.defectRefusal = captureErrors.unitFinished;
    return sample;
  });
  const [seeding] = useState(() => (seed === undefined ? Promise.resolve() : seed(api)));
  const [isSeeded, setIsSeeded] = useState(false);
  useEffect(() => {
    void seeding.then(() => {
      setIsSeeded(true);
    });
  }, [seeding]);
  if (!isSeeded) return null;
  return (
    <FourPointCaptureScreen
      api={api}
      requestId={sampleRequestId}
      canCapture={props.canCapture}
      touch={props.touch}
      onFinished={() => undefined}
    />
  );
}

const meta = {
  title: 'Fabric inspection/Capture screen',
  component: FreshCaptureScreen,
  args: { canCapture: true },
} satisfies Meta<typeof FreshCaptureScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A started inspection of six units, none measured: the result card says what is still needed. */
export const Started: Story = {};

/** The user may look but not record: every field only reads. */
export const ReadOnly: Story = { args: { canCapture: false } };

/** The server refuses a defect: its message shows above the form, and the form keeps what was entered. */
export const DefectRefused: Story = { args: { refuseDefects: true } };

/** On a tablet: the layout of the tablet mockup, in floor density, on one screen. A dark header bar with the roll and reading chips; tiles for the points, the defect and the zone, Undo last and Save defect on the left; the live result with the defects so far, the lot and the finish buttons on the right. The first roll is measured and has two defects, and a points tile and a zone are chosen. */
export const Tablet: Story = {
  args: { touch: true, seed: recordFirstRoll },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const points = await canvas.findByRole('radiogroup', { name: 'Severity' });
    await userEvent.click(within(points).getByRole('radio', { name: '3' }));
    const zones = canvas.getByRole('radiogroup', { name: 'Across the width' });
    await userEvent.click(within(zones).getByRole('radio', { name: 'Middle' }));
  },
};

/** The first roll has both readings and two defects: the live result is filled and the defects table lists them. */
export const ReadingsAndDefects: Story = { args: { seed: recordFirstRoll } };

/** Finish lot is pressed with one roll finished: the dialog counts the finished rolls against the minimum. */
export const FinishLotDialog: Story = {
  args: { seed: finishFirstRoll },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Finish lot' }));
  },
};

/** The first roll measured, the second flagged at receiving, the third taken out and the fourth in its place. */
async function workOnSample(api: SampleCaptureApi): Promise<void> {
  await recordFirstRoll(api);
  const { units } = await api.run();
  await api.removeSampleUnit({
    commandId: newCommandId(),
    inspectionUnitId: units[2]?.inspectionUnitId ?? '',
    reasonCode: 'damaged',
  });
  api.replaceRun((run) => ({
    ...run,
    units: run.units.map((unit, index) => (index === 1 ? { ...unit, sampleOrigin: 'flag' } : unit)),
  }));
}

/** With a sampling plan: the sample first, where each roll came from, and the other rolls behind a button. */
export const Sampled: Story = { args: { sampled: true, seed: workOnSample } };

/** The same on a tablet, in the picker. */
export const SampledTablet: Story = {
  args: { ...Sampled.args, touch: true },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Pick a roll' }),
    );
  },
};

/** One pixel in the colour of the cloth, so that the photo row has a picture. */
const CLOTH_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAI+ovwAAACwAAAAAAQABAAACAkQBADs=';

/** Picks two photos for the defect being entered. */
async function addPhotos({ canvasElement }: { canvasElement: HTMLElement }) {
  await within(canvasElement).findByRole('button', { name: 'Take photo' });
  const input = canvasElement.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('The form has no photo control.');
  const pixel = await (await fetch(CLOTH_PIXEL)).blob();
  const names = ['slub-1.gif', 'slub-2.gif'];
  await userEvent.upload(
    input,
    names.map((name) => new File([pixel], name, { type: 'image/gif' })),
  );
}

/** The first roll, whose hole has two photos. */
async function recordPhotographedRoll(api: SampleCaptureApi): Promise<void> {
  await recordFirstRoll(api);
  await accepted(
    api.recordDefect({
      commandId: newCommandId(),
      businessDate: sampleBusinessDate,
      inspectionUnitId: firstUnitId,
      defectCode: 'hole',
      severityClass: 'points_4',
      along: { value: '71.000', unit: 'MTR' },
      zone: 'right',
      photoFileIds: [newCommandId(), newCommandId()],
    }),
  );
}

/** A recorded defect lists its photos, and the next one already has two. */
export const Photos: Story = { args: { seed: recordPhotographedRoll }, play: addPhotos };

/** The same on a tablet. */
export const PhotosTablet: Story = { args: { ...Photos.args, touch: true }, play: addPhotos };
