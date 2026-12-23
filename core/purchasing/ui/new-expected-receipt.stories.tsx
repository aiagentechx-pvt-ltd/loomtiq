import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { NewExpectedReceipt } from './new-expected-receipt';
import { receivingSamplePeople } from './purchasing-receiving-sample';
import type { WeightUnitsRead } from './use-new-expected-receipt';

const sampleApi = () =>
  new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
const doNothing = () => undefined;
const kilograms: WeightUnitsRead = {
  load: { kind: 'ready', units: [{ code: 'KGM', name: 'Kilogram', decimals: 3 }] },
  retry: doNothing,
};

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
  args: {
    api: sampleApi(),
    weightUnits: kilograms,
    onSaved: doNothing,
    onBack: doNothing,
  },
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

async function enterPackages(canvasElement: HTMLElement) {
  const canvas = await chooseLines(canvasElement);
  const line = 'PO-0013 line 1';
  for (const number of [1, 2]) {
    await userEvent.click(canvas.getByRole('button', { name: `Add package to ${line}` }));
    const entered = {
      'Package number': `BX-${number}`,
      Lot: 'LOT-7',
      Quantity: '40',
      'Net weight': '10.5',
      'Gross weight': '11',
    };
    for (const [column, value] of Object.entries(entered)) {
      const box = canvas.getByRole('textbox', { name: `${column} of package ${number}, ${line}` });
      fireEvent.change(box, { target: { value } });
    }
    const type = canvas.getByRole('combobox', { name: `Type of package ${number}, ${line}` });
    // Each row's list stays in the page once opened, so the one to press is the one that is added.
    const body = within(document.body);
    const shownBefore = body.queryAllByTitle('Box').length;
    fireEvent.mouseDown(type);
    await waitFor(() => expect(body.getAllByTitle('Box').length).toBeGreaterThan(shownBefore));
    await userEvent.click(body.getAllByTitle('Box').at(-1) ?? type);
  }
  return canvas;
}

/** Two packages on the first line: its quantity is their sum and cannot be typed. */
export const Packages: Story = {
  play: async ({ canvasElement }) => {
    await enterPackages(canvasElement);
  },
};

/** Every rule a package can break, each named under its field; Save and submit is off. */
export const PackagesRefused: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await enterPackages(canvasElement);
    const broken = { 'Package number': 'BX-1', Quantity: '2.5', 'Gross weight': '9' };
    for (const [column, value] of Object.entries(broken)) {
      const box = canvas.getByRole('textbox', { name: `${column} of package 2, PO-0013 line 1` });
      fireEvent.change(box, { target: { value } });
    }
  },
};

/** No package types and no weight units: the lines can still be saved without packages. */
export const NoPackageTypes: Story = {
  args: {
    api: Object.assign(sampleApi(), { packageTypes: () => Promise.resolve({ rows: [] }) }),
    weightUnits: { load: { kind: 'failed' }, retry: doNothing },
  },
  play: async ({ canvasElement }) => {
    await chooseLines(canvasElement);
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
