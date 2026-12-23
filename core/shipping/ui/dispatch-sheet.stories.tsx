import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { DispatchSheetView } from './dispatch-sheet';
import { MemoryShippingApi } from './memory-shipping-api';
import { createShippingSample, shippingSampleIds } from './shipping-sample';

const { ready } = createShippingSample();
const variantsAndNone = [
  { id: '0199b2a0-7c31-7abc-8def-470000000001', code: 'S', label: 'Small' },
  { id: '0199b2a0-7c31-7abc-8def-470000000002', code: 'M', label: 'Medium' },
  { id: '0199b2a0-7c31-7abc-8def-470000000003', code: 'L', label: 'Large' },
  null,
];
const mixedVariantSheet = {
  ...ready,
  lines: ready.lines
    .slice(0, 1)
    .flatMap((line) =>
      variantsAndNone.map((variant, index) => ({ ...line, lineNumber: index + 1, variant })),
    ),
};

const meta = {
  title: 'Shipping/Dispatch sheet',
  component: DispatchSheetView,
  args: {
    api: new MemoryShippingApi({ withSampleDispatches: true }),
    dispatchId: shippingSampleIds.readyDispatch,
  },
} satisfies Meta<typeof DispatchSheetView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The dispatch note of a ready dispatch: customer, vehicle and the lines it carries. */
export const DispatchNote: Story = {};

/** The outbound gate pass, with the code the guard scans. */
export const GatePass: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: 'Gate pass' }));
  },
};

/** One item in three variants and without one: the guard tells the lines apart. */
export const GatePassVariants: Story = {
  args: { api: { dispatch: () => Promise.resolve(mixedVariantSheet) } },
  play: GatePass.play,
};

/** The picking list the store works from. */
export const PickingList: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: 'Picking list' }));
  },
};

/** The dispatch has gone through the gate, so the note says who shipped it and when. */
export const ShippedDispatchNote: Story = {
  args: { dispatchId: shippingSampleIds.shippedDispatch },
};

/** No dispatch has this id. */
export const NotFound: Story = {
  args: { api: new MemoryShippingApi() },
};
