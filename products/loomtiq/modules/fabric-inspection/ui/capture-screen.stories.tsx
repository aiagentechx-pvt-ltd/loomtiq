import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

/** Each render gets its own server stand-in, so a reading made in one story never leaks into another. */
function FreshCaptureScreen(props: { canCapture: boolean }) {
  const [api] = useState(() => new SampleCaptureApi());
  return (
    <FourPointCaptureScreen
      api={api}
      requestId={sampleRequestId}
      canCapture={props.canCapture}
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
