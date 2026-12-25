import type { Meta, StoryObj } from '@storybook/react-vite';
import { fireEvent, userEvent, within } from 'storybook/test';
import type { HandlingUnitView, LocationRow, PickOrder, StockLine } from '@loomtiq/contracts';
import { DispatchForm } from './dispatch-form';
import { MemoryShippingApi } from './memory-shipping-api';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const place: LocationRow = {
  id: sampleId(60, 1),
  code: 'FG-01',
  name: 'Finished goods',
  type: 'storage',
  path: 'FG-01',
};

function stockLine(index: number, onHand: string): StockLine {
  return {
    stockKeyId: sampleId(63, index),
    item: { id: sampleId(64, index), code: `item_${String(index)}`, name: `Item ${String(index)}` },
    variant: null,
    location: { id: place.id, code: place.code, type: place.type, path: place.path },
    status: 'available',
    statusReason: null,
    stateKey: 'available',
    segment: null,
    onHand: { value: onHand, unit: 'H87' },
    reserved: null,
    availableToPromise: { value: onHand, unit: 'H87' },
    lot: null,
    handlingUnit: null,
    lastMovementAt: '2026-12-01T06:00:00.000Z',
  };
}

const looseStock = [stockLine(1, '100.000000'), stockLine(2, '40.000000')];

const sampleUnit: HandlingUnitView = {
  id: sampleId(65, 1),
  code: 'C1',
  typeKey: 'package',
  parent: null,
  location: { id: place.id, code: place.code, path: place.path },
  attributes: [],
  children: [],
  contents: [stockLine(11, '12.000000'), stockLine(12, '8.000000')],
  nestedContents: [],
};

/** Three lots of one item: L-1 has too little life left, and L-2 is the first to take. */
const lotExpiryDates = ['2026-12-28', '2027-03-01', '2027-06-01'];

const lotStock = lotExpiryDates.map((_, position) => ({
  ...stockLine(position + 1, '40.000000'),
  item: { id: sampleId(64, 1), code: 'item_1', name: 'Item 1' },
  lot: { id: sampleId(66, position + 1), code: `L-${String(position + 1)}`, attributes: [] },
}));

const lotPickOrder: PickOrder = {
  policy: { id: 'first_expired', version: 1 },
  ordered: true,
  rows: lotStock.map(({ stockKeyId, lot: { id, code }, onHand }, position) => ({
    kind: 'loose',
    stockKeyId,
    handlingUnit: null,
    lot: { id, code },
    expiryDate: lotExpiryDates[position] ?? null,
    onHand,
    belowMinimumLife: position === 0,
  })),
};

const placeLabel = 'Finished goods place';

const meta = {
  title: 'Shipping/Dispatch form',
  component: DispatchForm,
  args: {
    api: new MemoryShippingApi(),
    loadPlaces: () => Promise.resolve([place]),
    loadStock: () => Promise.resolve(looseStock),
    findUnit: (scanned) =>
      Promise.resolve(
        scanned === sampleUnit.code
          ? { handlingUnitId: sampleUnit.id, code: sampleUnit.code }
          : null,
      ),
    loadUnit: () => Promise.resolve(sampleUnit),
    timeZone: 'Asia/Kolkata',
    onCreated: () => undefined,
  },
} satisfies Meta<typeof DispatchForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A blank form: the header fields, and a stock card that waits for a place. */
export const Blank: Story = {};

/** Create is pressed on a blank form: each required field says what to type. */
export const RequiredFieldsEmpty: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Create dispatch' }),
    );
  },
};

/** The header is filled and a place is chosen: its loose stock is listed with the quantity to take. */
export const PlaceChosen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: 'Customer' }), 'First Customer');
    await userEvent.type(canvas.getByRole('textbox', { name: 'Customer reference' }), 'CO-1001');
    await userEvent.type(canvas.getByRole('textbox', { name: 'Vehicle' }), 'TRK-7781');
    await userEvent.type(canvas.getByRole('textbox', { name: 'Driver' }), 'Rahul K');
    fireEvent.mouseDown(canvas.getByRole('combobox', { name: placeLabel }));
    const option = await within(canvasElement.ownerDocument.body).findByTitle(
      'FG-01 Finished goods',
    );
    fireEvent.click(option);
  },
};

/** A unit is scanned after the place is chosen, and is listed to go whole. */
export const UnitScanned: Story = {
  play: async (context) => {
    await PlaceChosen.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.type(
      canvas.getByRole('textbox', { name: 'Scan or type a unit code' }),
      `${sampleUnit.code}{Enter}`,
    );
  },
};

/** Lots in the order they expire: the first has too little life left, and the last is taken out of order. */
export const LotsInExpiryOrder: Story = {
  args: {
    loadStock: () => Promise.resolve(lotStock),
    loadOrderedStock: () => Promise.resolve(lotPickOrder),
  },
  play: async (context) => {
    await PlaceChosen.play?.(context);
    await userEvent.type(
      await within(context.canvasElement).findByRole('textbox', {
        name: 'Quantity to take of item_1, lot L-3',
      }),
      '10',
    );
  },
};
