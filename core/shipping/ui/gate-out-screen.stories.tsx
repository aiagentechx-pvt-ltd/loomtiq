import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { GateOutScreen } from './gate-out-screen';
import { MemoryShippingApi } from './memory-shipping-api';
import type { GateOutApi } from './use-gate-out';

const scanLabel = 'Scan the gate pass, or type the pass or dispatch number';

/** Types a code into the scan box and presses Enter, as a scanner does. */
async function scan(canvasElement: HTMLElement, code: string): Promise<void> {
  const box = await within(canvasElement).findByRole('textbox', { name: scanLabel });
  await userEvent.type(box, `${code}{Enter}`);
}

const sampleApi = new MemoryShippingApi({ withSampleDispatches: true });

const lostAnswerApi: GateOutApi = {
  lookupDispatch: (code) => sampleApi.lookupDispatch(code),
  gateOut: () => Promise.reject(new Error('offline')),
};

const meta = {
  title: 'Shipping/Gate-out screen',
  component: GateOutScreen,
  args: { api: new MemoryShippingApi({ withSampleDispatches: true }) },
} satisfies Meta<typeof GateOutScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing is scanned yet: the scan box and its hint. */
export const WaitingForScan: Story = {};

/** A ready dispatch is scanned: its card shows with Confirm gate-out. */
export const ReadyDispatchScanned: Story = {
  play: async ({ canvasElement }) => {
    await scan(canvasElement, 'DSP-00001');
  },
};

/** A dispatch that already went through the gate is scanned: the card says when, and offers no gate-out. */
export const ShippedDispatchScanned: Story = {
  play: async ({ canvasElement }) => {
    await scan(canvasElement, 'DSP-00002');
  },
};

/** The answer to a gate-out is lost: the alert on top offers to send it again. */
export const LostAnswer: Story = {
  args: { api: lostAnswerApi },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement);
    await scan(canvasElement, 'DSP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    await screen.findByRole('button', { name: 'Try again' });
  },
};

/** A code that no dispatch has. */
export const UnknownCode: Story = {
  play: async ({ canvasElement }) => {
    await scan(canvasElement, 'DSP-99999');
  },
};
