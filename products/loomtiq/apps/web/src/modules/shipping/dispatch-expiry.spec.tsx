import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  shelfLifeErrors,
  type HandlingUnitView,
  type PickOrder,
  type StockLine,
} from '@loomtiq/contracts';
import {
  DispatchForm,
  GateOutScreen,
  MemoryShippingApi,
  shippingSamplePassCode,
  type ShippingApi,
} from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

type PickRow = PickOrder['rows'][number];

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const place = { id: sampleId(60, 1), code: 'FG-01', type: 'storage', path: 'FG-01' };
const item = { id: sampleId(64, 1), code: 'item_1', name: 'Item 1' };
const otherItem = { id: sampleId(64, 2), code: 'item_2', name: 'Item 2' };
const pieces = { value: '100.000000', unit: 'H87' };

const lotOf = (index: number) => ({ id: sampleId(66, index), code: `L-${String(index)}` });

function lotStock(index: number): StockLine {
  return {
    stockKeyId: sampleId(63, index),
    item,
    variant: null,
    location: place,
    status: 'available',
    statusReason: null,
    stateKey: 'available',
    segment: null,
    onHand: pieces,
    reserved: null,
    availableToPromise: pieces,
    lot: { ...lotOf(index), attributes: [] },
    handlingUnit: null,
    lastMovementAt: '2026-12-01T06:00:00.000Z',
  };
}

function looseRow(index: number, expiryDate: string, belowMinimumLife = false): PickRow {
  return {
    kind: 'loose',
    stockKeyId: sampleId(63, index),
    handlingUnit: null,
    lot: lotOf(index),
    expiryDate,
    onHand: pieces,
    belowMinimumLife,
  };
}

const pallet: HandlingUnitView = {
  id: sampleId(65, 1),
  code: 'P1',
  typeKey: 'pallet',
  parent: null,
  location: { id: place.id, code: place.code, path: place.path },
  attributes: [],
  children: [],
  contents: [],
  nestedContents: [lotStock(11), lotStock(12)],
};

function palletRow(expiryDate: string, belowMinimumLife = false): PickRow {
  return {
    kind: 'unit',
    stockKeyId: null,
    handlingUnit: { id: pallet.id, code: pallet.code, typeKey: pallet.typeKey },
    lot: null,
    expiryDate,
    onHand: pieces,
    belowMinimumLife,
  };
}

const pickOrderOf = (rows: PickRow[], ordered = true): PickOrder => ({
  policy: { id: 'first_expired', version: 1 },
  ordered,
  rows,
});

/** Lot L-2 has too little life left; of the rest, L-3 expires before L-1. */
const shortThenTwoLots = pickOrderOf([
  looseRow(2, '2026-12-28', true),
  looseRow(3, '2027-03-01'),
  looseRow(1, '2027-06-01'),
]);

function renderForm(options: {
  loadOrderedStock?: (itemId: string, placeId: string) => Promise<PickOrder>;
  createDispatch?: ShippingApi['createDispatch'];
  stock?: StockLine[];
  loadUnit?: () => Promise<HandlingUnitView>;
}) {
  const createDispatch = vi.fn<ShippingApi['createDispatch']>(
    options.createDispatch ?? (() => Promise.reject(new Error('not sent in this test'))),
  );
  const { stock = [lotStock(1), lotStock(2), lotStock(3)] } = options;
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchForm
        api={{ createDispatch }}
        loadPlaces={() => Promise.resolve([{ ...place, name: 'Finished goods' }])}
        loadStock={() => Promise.resolve(stock)}
        findUnit={() => Promise.resolve({ handlingUnitId: pallet.id, code: pallet.code })}
        loadUnit={options.loadUnit ?? (() => Promise.resolve(pallet))}
        {...(options.loadOrderedStock && { loadOrderedStock: options.loadOrderedStock })}
        timeZone="UTC"
        onCreated={vi.fn()}
      />
    </UiKitProvider>,
  );
  return { createDispatch };
}

async function choosePlace() {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Finished goods place' }));
  fireEvent.click(await screen.findByTitle('FG-01 Finished goods'));
}

async function scanPallet() {
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Scan or type a unit code' }),
    'P1{Enter}',
  );
}

const quantityOfLot = (index: number) =>
  screen.findByRole('textbox', { name: `Quantity to take of item_1, lot L-${String(index)}` });

const rowOf = (field: HTMLElement) => within(field.closest('tr') ?? field);

describe('dispatch form, stock with an expiry date', () => {
  it('#1558 TC1 lots show in the pick order, each with its expiry date', async () => {
    const loadOrderedStock = vi.fn(() => Promise.resolve(shortThenTwoLots));
    renderForm({ loadOrderedStock });
    await choosePlace();
    await quantityOfLot(1);

    const rows = screen.getAllByRole('row').slice(1);

    expect(rows.map((row) => within(row).getAllByRole('cell')[1]?.textContent)).toEqual([
      expect.stringMatching(/^28 Dec 2026Lot L-2/),
      expect.stringMatching(/^1 Mar 2027Lot L-3/),
      expect.stringMatching(/^1 Jun 2027Lot L-1/),
    ]);
    expect(loadOrderedStock.mock.calls).toEqual([[item.id, place.id]]);
  });

  it('#1558 TC2 a lot with too little life left has its tag and cannot be taken, with the reason read out', async () => {
    renderForm({ loadOrderedStock: () => Promise.resolve(shortThenTwoLots) });
    await choosePlace();

    const field = await quantityOfLot(2);

    expect(field).toBeDisabled();
    expect(field).toHaveAccessibleDescription('Too little life left to ship.');
    expect(rowOf(field).getByText('Short life')).toBeDefined();
    expect(field.closest('tr')?.querySelector('[data-status-shape="triangle"]')).not.toBeNull();
  });

  it('#1558 TC3 a later lot can be taken, and its row says it is not the first to expire', async () => {
    const { createDispatch } = renderForm({
      loadOrderedStock: () => Promise.resolve(shortThenTwoLots),
    });
    await choosePlace();
    const first = await quantityOfLot(3);
    const second = await quantityOfLot(1);

    await userEvent.type(first, '10');
    expect(screen.queryByText('Not the first to expire')).toBeNull();
    await userEvent.type(second, '5');
    expect(second).toHaveAccessibleDescription('Not the first to expire');
    expect(second.closest('tr')).toHaveTextContent('Not the first to expire');

    for (const name of ['Customer', 'Customer reference', 'Vehicle', 'Driver']) {
      await userEvent.type(screen.getByRole('textbox', { name }), 'X-1');
    }
    await userEvent.click(screen.getByRole('button', { name: /Create dispatch$/ }));
    await vi.waitFor(() => {
      expect(createDispatch.mock.calls[0]?.[0].lines).toEqual([
        { kind: 'stock', stockKeyId: sampleId(63, 3), quantity: { value: '10', unit: 'H87' } },
        { kind: 'stock', stockKeyId: sampleId(63, 1), quantity: { value: '5', unit: 'H87' } },
      ]);
    });
  });

  it.each([
    ['the policy gives no order', () => Promise.resolve(pickOrderOf(shortThenTwoLots.rows, false))],
    ['the page reads no order', undefined],
  ])('#1558 TC4 the table is as before when %s', async (_, loadOrderedStock) => {
    renderForm(loadOrderedStock === undefined ? {} : { loadOrderedStock });
    await choosePlace();

    const fields = await screen.findAllByRole('textbox', { name: 'Quantity to take of item_1' });

    expect(fields).toHaveLength(3);
    expect(fields.every((field) => !field.hasAttribute('disabled'))).toBe(true);
    expect(screen.queryByRole('columnheader', { name: 'Expiry date' })).toBeNull();
  });

  it('#1558 TC4 rows of several items keep their order when there is no pick order', async () => {
    const stock = [lotStock(1), { ...lotStock(2), item: otherItem }, lotStock(3)];
    renderForm({ stock });
    await choosePlace();
    await screen.findByRole('textbox', { name: 'Quantity to take of item_2' });

    const fields = screen.getAllByRole('textbox', { name: /^Quantity to take of/ });

    expect(fields.map((field) => field.getAttribute('aria-label'))).toEqual([
      'Quantity to take of item_1',
      'Quantity to take of item_2',
      'Quantity to take of item_1',
    ]);
  });

  it('#1558 TC4 the stock can still be taken when its order cannot be read', async () => {
    renderForm({ loadOrderedStock: () => Promise.reject(new Error('offline')) });
    await choosePlace();

    expect(await screen.findByText(/The expiry order could not be loaded/)).toBeDefined();
    expect(
      await screen.findAllByRole('textbox', { name: 'Quantity to take of item_1' }),
    ).toHaveLength(3);
  });

  it('#1558 TC5 a pallet is one row with its earliest expiry date', async () => {
    renderForm({
      loadOrderedStock: () =>
        Promise.resolve(pickOrderOf([looseRow(3, '2027-01-15'), palletRow('2027-02-01')])),
    });

    await scanPallet();

    const units = await screen.findByRole('table', { name: 'Units on this dispatch' });
    expect(within(units).getAllByRole('cell', { name: /1 Feb 2027/ })).toHaveLength(1);
    expect(within(units).getByText('Not the first to expire')).toBeDefined();
  });

  it('#1558 TC5 a pallet of two items goes out of order when either item has stock that expires before', async () => {
    const unit = {
      ...pallet,
      nestedContents: [lotStock(11), { ...lotStock(12), item: otherItem }],
    };
    const earlierStock = [looseRow(3, '2027-01-15'), palletRow('2027-02-01')];
    renderForm({
      loadUnit: () => Promise.resolve(unit),
      loadOrderedStock: (itemId) =>
        Promise.resolve(
          pickOrderOf(itemId === otherItem.id ? earlierStock : [palletRow('2027-02-01')]),
        ),
    });

    await scanPallet();

    expect(await screen.findByText('Not the first to expire')).toBeDefined();
  });

  it('#1558 TC4 a pallet scanned twice before it is loaded goes on once, before its order is read', async () => {
    const loads: ((unit: HandlingUnitView) => void)[] = [];
    renderForm({
      loadUnit: () => new Promise((resolve) => loads.push(resolve)),
      loadOrderedStock: () => new Promise(() => undefined),
    });
    await scanPallet();
    await scanPallet();
    await vi.waitFor(() => {
      expect(loads).toHaveLength(2);
    });

    for (const finishLoad of loads) {
      finishLoad(pallet);
    }

    const units = await screen.findByRole('table', { name: 'Units on this dispatch' });
    expect(within(units).getAllByRole('button', { name: /Remove/ })).toHaveLength(1);
  });

  it('#1558 TC2 a scanned pallet with too little life left is not added, and the scan says why', async () => {
    renderForm({
      loadOrderedStock: () => Promise.resolve(pickOrderOf([palletRow('2026-12-28', true)])),
    });

    await scanPallet();

    expect(
      await screen.findByText(
        'Unit P1 has too little life left to ship. Its earliest expiry date is 28 Dec 2026.',
      ),
    ).toBeDefined();
    expect(screen.queryByRole('table', { name: 'Units on this dispatch' })).toBeNull();
  });

  it('#1558 TC2 the reason a pallet came off stays when the next scan has its own message', async () => {
    let answerOrder: (order: PickOrder) => void = () => undefined;
    renderForm({
      loadOrderedStock: () =>
        new Promise((resolve) => {
          answerOrder = resolve;
        }),
    });
    await scanPallet();
    await screen.findByRole('table', { name: 'Units on this dispatch' });
    await scanPallet();
    await screen.findByText('Unit P1 is already on this dispatch.');

    answerOrder(pickOrderOf([palletRow('2026-12-28', true)]));

    expect(await screen.findByText(/Unit P1 has too little life left to ship/)).toBeDefined();
  });

  it('#1558 TC4 a pallet still goes on when its order cannot be read', async () => {
    renderForm({ loadOrderedStock: () => Promise.reject(new Error('offline')) });

    await scanPallet();

    expect(await screen.findByRole('table', { name: 'Units on this dispatch' })).toBeDefined();
    expect(await screen.findByText(/The expiry order could not be loaded/)).toBeDefined();
  });

  it('#1558 TC6 a lot is taken and undone with the keyboard alone, past the one that cannot be taken', async () => {
    renderForm({ loadOrderedStock: () => Promise.resolve(shortThenTwoLots) });
    await choosePlace();
    const first = await quantityOfLot(3);
    screen.getByRole('textbox', { name: 'Scan or type a unit code' }).focus();
    while (document.activeElement !== first && document.activeElement !== document.body) {
      expect(document.activeElement).not.toBe(await quantityOfLot(2));
      await userEvent.tab();
    }

    await userEvent.keyboard('10');
    expect(screen.getByText(/Pieces: 10/)).toBeDefined();
    await userEvent.keyboard('{Backspace}{Backspace}');

    expect(first).toHaveValue('');
    expect(screen.queryByText(/Pieces: 10/)).toBeNull();
  });
});

describe('refusals about shelf life', () => {
  const refusals = [
    {
      error: shelfLifeErrors.stockExpired,
      words: 'Lot L-9 expired on 24 Dec 2026. Expired stock cannot be used.',
    },
    {
      error: shelfLifeErrors.dispatchLifeTooShort,
      words:
        'Lot L-9 has too little life left for a dispatch. Its expiry date is 24 Dec 2026. Choose stock with more life.',
    },
  ];

  const refuse = ({ code, message }: { code: string; message: string }, field: string) =>
    Promise.resolve({
      ok: false as const,
      failure: {
        code,
        message,
        fields: [{ field, message: `${message} (item_1, lot L-9, 2026-12-24)` }],
      },
    });

  it.each(refusals)(
    '#1558 TC2 a create refused with $error.code names the lot and its date',
    async ({ error, words }) => {
      renderForm({ createDispatch: () => refuse(error, 'lines.0.stockKeyId') });
      await scanPallet();
      await screen.findByRole('table', { name: 'Units on this dispatch' });
      for (const name of ['Customer', 'Customer reference', 'Vehicle', 'Driver']) {
        await userEvent.type(screen.getByRole('textbox', { name }), 'X-1');
      }

      await userEvent.click(screen.getByRole('button', { name: /Create dispatch$/ }));

      expect(await screen.findByText(words)).toBeDefined();
    },
  );

  it.each(refusals)(
    '#1558 TC2 a gate-out refused with $error.code names the lot and its date',
    async ({ error, words }) => {
      const memory = new MemoryShippingApi({ withSampleDispatches: true });
      render(
        <UiKitProvider timeZone="UTC" colorScheme="light">
          <GateOutScreen
            api={{
              lookupDispatch: (code) => memory.lookupDispatch(code),
              gateOut: () => refuse(error, 'dispatchId'),
            }}
          />
        </UiKitProvider>,
      );
      await userEvent.type(
        screen.getByRole('textbox', { name: /Scan the gate pass/ }),
        `${shippingSamplePassCode}{Enter}`,
      );

      await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

      expect(await screen.findByText(new RegExp(words))).toBeDefined();
    },
  );
});
