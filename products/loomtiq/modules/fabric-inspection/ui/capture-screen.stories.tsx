import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { captureErrors } from '@loomtiq/contracts';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

/** Each render gets its own server stand-in, so a reading made in one story never leaks into another. */
function FreshCaptureScreen(props: {
  canCapture: boolean;
  refuseDefects?: boolean;
  touch?: boolean;
}) {
  const [api] = useState(() => {
    const sample = new SampleCaptureApi();
    if (props.refuseDefects) sample.defectRefusal = captureErrors.unitFinished;
    return sample;
  });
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

/** On a tablet: floor density, so every control and the points tiles are large. */
export const Tablet: Story = { args: { touch: true } };
