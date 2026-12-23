import type { Meta, StoryObj } from '@storybook/react-vite';
import { fireEvent, userEvent, waitFor, within } from 'storybook/test';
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

/** Each row's list stays in the page once opened, so the option is looked for in the row's own list. */
async function pickType(
  canvas: ReturnType<typeof within>,
  { number, label }: { number: number; label: string },
) {
  const box = canvas.getByRole('combobox', { name: `Type of package ${number}, PO-0013 line 1` });
  fireEvent.mouseDown(box);
  const option = await waitFor(() => {
    const list = document.getElementById(box.getAttribute('aria-controls') ?? '');
    if (!list?.parentElement) throw new Error('The list of package types is not open.');
    return within(list.parentElement).getByTitle(label);
  });
  await userEvent.click(option);
}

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
    await pickType(canvas, { number, label: 'Box' });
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

async function enterDrum(canvasElement: HTMLElement) {
  const canvas = await enterPackages(canvasElement);
  await pickType(canvas, { number: 1, label: 'Drum' });
  const fillHeight = canvas.getByRole('textbox', { name: /^Fill height/ });
  fireEvent.change(fillHeight, { target: { value: '41.55' } });
  return canvas;
}

/** A type that asks for attributes: one value does not fit its unit and one required date is missing. */
export const PackageAttributes: Story = {
  play: async ({ canvasElement }) => {
    await enterDrum(canvasElement);
  },
};

/** Another type after that: the value it does not take is gone, and the notice names it. */
export const PackageTypeChanged: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await enterDrum(canvasElement);
    await pickType(canvas, { number: 1, label: 'Carton' });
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
