import type { Meta, StoryObj } from '@storybook/react-vite';
import { fireEvent, userEvent, within } from 'storybook/test';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { NewExpectedReceipt } from './new-expected-receipt';
import { receivingSamplePeople } from './purchasing-receiving-sample';

const sampleApi = () =>
  new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
const doNothing = () => undefined;

async function chooseLines(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  fireEvent.mouseDown(await canvas.findByRole('combobox', { name: /Supplier/ }));
  const [option] = await within(document.body).findAllByTitle('SUP-002 Second Supplier');
  if (!option) throw new Error('The sample supplier is not offered.');
  await userEvent.click(option);
  for (const useLine of await canvas.findAllByRole('checkbox')) {
    await userEvent.click(useLine);
  }
  return canvas;
}

const meta = {
  title: 'Purchasing/New expected receipt',
  component: NewExpectedReceipt,
  args: { api: sampleApi(), onSaved: doNothing, onBack: doNothing },
} satisfies Meta<typeof NewExpectedReceipt>;
export default meta;
type Story = StoryObj<typeof meta>;

/** No supplier yet: the lines wait for one, and the arrival date is empty. */
export const Start: Story = {};

/** A supplier with both open lines chosen: each takes what other receipts do not declare. */
export const LinesChosen: Story = {
  play: async ({ canvasElement }) => {
    await chooseLines(canvasElement);
  },
};

/** 12.5 in a unit without decimals: the reason is under the field and Save and submit is off. */
export const QuantityRefused: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await chooseLines(canvasElement);
    const quantity = canvas.getByRole('textbox', { name: 'Quantity of PO-0013 line 1' });
    fireEvent.change(quantity, { target: { value: '12.5' } });
  },
};

/** The receipt was saved and its submit refused: only the submit is offered again. */
export const NotSubmitted: Story = {
  args: {
    api: Object.assign(sampleApi(), {
      submitExpectedReceipt: () =>
        Promise.resolve({ ok: false, failure: purchasingCommandErrors.expectedReceiptVoided }),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = await chooseLines(canvasElement);
    const arrival = canvas.getByRole('textbox', { name: /Arrival date/ });
    fireEvent.mouseDown(arrival);
    fireEvent.change(arrival, { target: { value: '2026-12-28' } });
    fireEvent.keyDown(arrival, { key: 'Enter', keyCode: 13 });
    await userEvent.click(canvas.getByRole('button', { name: /Save and submit$/ }));
  },
};

/** The open orders could not be read: Try again, and no form. */
export const Failed: Story = {
  args: {
    api: Object.assign(sampleApi(), {
      openOrderSuppliers: () => Promise.reject(new Error('The read failed.')),
    }),
  },
};
