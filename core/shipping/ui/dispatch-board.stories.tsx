import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { DispatchBoard } from './dispatch-board';
import { MemoryShippingApi } from './memory-shipping-api';

const meta = {
  title: 'Shipping/Dispatch board',
  component: DispatchBoard,
  args: {
    api: new MemoryShippingApi({ withSampleDispatches: true }),
    onNew: () => undefined,
    onOpen: () => undefined,
  },
} satisfies Meta<typeof DispatchBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The Ready tab lists the dispatch that waits at the gate. */
export const Ready: Story = {};

/** The All tab lists the ready dispatch and the one that has gone through the gate. */
export const AllDispatches: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: 'All' }));
  },
};

/** A user who may only view dispatches, such as the gate guard, has no New dispatch button. */
export const ViewOnly: Story = {
  args: { onNew: undefined },
};

/** No dispatch has been made yet. */
export const Empty: Story = {
  args: { api: new MemoryShippingApi() },
};

const cancellingApi = new MemoryShippingApi({ withSampleDispatches: true });

/** A user who may cancel opens the cancel dialog for the ready dispatch. */
export const CancelReady: Story = {
  args: { api: cancellingApi, cancelApi: cancellingApi },
  play: async ({ canvasElement }) => {
    const board = within(canvasElement);
    await userEvent.click(await board.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await board.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    await within(dialog).findByRole('button', { name: 'Keep dispatch' });
    await within(dialog).findByRole('button', { name: 'Cancel dispatch' });
  },
};
