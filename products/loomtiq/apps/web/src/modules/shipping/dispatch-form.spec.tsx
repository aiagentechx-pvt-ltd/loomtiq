import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  dispatchErrors,
  type CreateDispatchInput,
  type HandlingUnitView,
  type StockLine,
} from '@loomtiq/contracts';
import { DispatchForm, type ShippingApi } from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const placeRow = {
  id: sampleId(60, 1),
  code: 'FG-01',
  name: 'Finished goods',
  type: 'storage',
  path: 'FG-01',
};
const created = {
  commandId: sampleId(61, 1),
  dispatchId: sampleId(62, 1),
  number: 'DSP-00001',
  passNumber: 'GP-00001',
  passCode: 'dp-0199b2a0-7c31-4abc-8def-000000000001',
};

function stockLine(index: number, over: Partial<StockLine> = {}): StockLine {
  return {
    stockKeyId: sampleId(63, index),
    item: { id: sampleId(64, index), code: `item_${index}`, name: `Item ${index}` },
    variant: null,
    location: { id: placeRow.id, code: 'FG-01', type: 'storage', path: 'FG-01' },
    status: 'available',
    statusReason: null,
    stateKey: 'available',
    segment: null,
    onHand: { value: '100.000000', unit: 'H87' },
    reserved: null,
    availableToPromise: { value: '100.000000', unit: 'H87' },
    lot: null,
    handlingUnit: null,
    lastMovementAt: '2026-12-01T06:00:00.000Z',
    ...over,
  };
}

function unitView(
  code: string,
  index: number,
  over: Partial<HandlingUnitView> = {},
): HandlingUnitView {
  return {
    id: sampleId(65, index),
    code,
    typeKey: 'package',
    parent: null,
    location: { id: placeRow.id, code: 'FG-01', path: 'FG-01' },
    attributes: [],
    children: [],
    contents: [stockLine(index + 10), stockLine(index + 20)],
    nestedContents: [],
    ...over,
  };
}

const looseStock = [stockLine(1)];
const loadPlaces = () => Promise.resolve([placeRow]);

type CreateDispatch = Mock<ShippingApi['createDispatch']>;

const acceptingApi = (): CreateDispatch =>
  vi.fn<ShippingApi['createDispatch']>(() => Promise.resolve({ ok: true, result: created }));

interface FormOptions {
  stock?: StockLine[];
  createDispatch?: CreateDispatch;
  view?: HandlingUnitView;
}

function renderForm({
  stock = looseStock,
  createDispatch = acceptingApi(),
  view = unitView('C1', 1),
}: FormOptions = {}) {
  const send = createDispatch;
  const onCreated = vi.fn();
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchForm
        api={{ createDispatch: send }}
        loadPlaces={loadPlaces}
        loadStock={() => Promise.resolve(stock)}
        findUnit={(scanned) =>
          Promise.resolve(
            scanned === view.code ? { handlingUnitId: view.id, code: view.code } : null,
          )
        }
        loadUnit={() => Promise.resolve(view)}
        timeZone="UTC"
        onCreated={onCreated}
      />
    </UiKitProvider>,
  );
  return { send, onCreated, unit: view };
}

async function fillHeader() {
  await userEvent.type(screen.getByRole('textbox', { name: 'Customer' }), 'First Customer');
  await userEvent.type(screen.getByRole('textbox', { name: 'Customer reference' }), 'CO-1001');
  await userEvent.type(screen.getByRole('textbox', { name: 'Vehicle' }), 'TRK-7781');
  await userEvent.type(screen.getByRole('textbox', { name: 'Driver' }), 'Rahul K');
}

async function choosePlace() {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Finished goods place' }));
  fireEvent.click(await screen.findByTitle('FG-01 Finished goods'));
}

async function scanUnit(code: string) {
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Scan or type a unit code' }),
    `${code}{Enter}`,
  );
}

async function create() {
  await userEvent.click(await screen.findByRole('button', { name: /Create dispatch$/ }));
}

function changeText(name: string | RegExp, text: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value: text } });
}

function sentCommand(send: CreateDispatch, call = 0): CreateDispatchInput {
  const command = send.mock.calls[call]?.[0];
  if (command === undefined) {
    throw new Error(`createDispatch was not called ${call + 1} times`);
  }
  return command;
}

describe('dispatch form', () => {
  it('FGD-T11 TC1 a scanned unit goes on the dispatch whole, as one unit line', async () => {
    const { send, onCreated, unit } = renderForm();
    await fillHeader();

    await scanUnit('C1');
    expect(await screen.findByRole('table', { name: 'Units on this dispatch' })).toBeDefined();
    await create();

    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(created.dispatchId);
    });
    expect(sentCommand(send).lines).toEqual([{ kind: 'unit', handlingUnitId: unit.id }]);
  });

  it('FGD-T11 TC2 a loose quantity goes on the dispatch as one stock line in its unit', async () => {
    const { send, onCreated } = renderForm();
    await fillHeader();
    await choosePlace();

    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
      '100',
    );
    await create();

    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(created.dispatchId);
    });
    expect(sentCommand(send).lines).toEqual([
      { kind: 'stock', stockKeyId: sampleId(63, 1), quantity: { value: '100', unit: 'H87' } },
    ]);
  });

  it('FGD-T11 TC3 stock that sits in a unit is not offered loose; its unit code is', async () => {
    const inUnit = stockLine(2, {
      handlingUnit: { id: sampleId(65, 9), code: 'C9', typeKey: 'package', attributes: [] },
    });
    renderForm({ stock: [stockLine(1), inUnit] });
    await choosePlace();

    expect(
      await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
    ).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'Quantity to take of item_2' })).toBeNull();
    expect(screen.getByText('Stock in units goes on by its unit code: C9.')).toBeDefined();
  });

  it('FGD-T11 TC4 a quantity above what can be promised blocks the dispatch with a message on its row', async () => {
    const { send } = renderForm();
    await fillHeader();
    await choosePlace();

    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Quantity to take of item_1' }),
      '150',
    );
    await create();

    expect(screen.getAllByText(/^More than the .* available\.$/).length).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('FGD-T11 TC5 a refusal that names a line shows at that line', async () => {
    const createDispatch = vi.fn<ShippingApi['createDispatch']>(() =>
      Promise.resolve({
        ok: false,
        failure: {
          code: dispatchErrors.unitNotDispatchable.code,
          message: dispatchErrors.unitNotDispatchable.message,
          fields: [
            {
              field: 'lines.0.handlingUnitId',
              message: dispatchErrors.unitNotDispatchable.message,
            },
          ],
        },
      }),
    );
    renderForm({ createDispatch });
    await fillHeader();
    await scanUnit('C1');
    await screen.findByRole('table', { name: 'Units on this dispatch' });

    await create();

    const words = await screen.findByText(dispatchErrors.unitNotDispatchable.message);
    expect(words.closest('td')?.textContent).toContain('C1');
  });

  it('FGD-T11 TC6 a send whose answer was lost goes again with the same command id', async () => {
    const createDispatch = vi
      .fn<ShippingApi['createDispatch']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, result: created });
    const { onCreated } = renderForm({ createDispatch });
    await fillHeader();
    await scanUnit('C1');
    await screen.findByRole('table', { name: 'Units on this dispatch' });

    await create();
    await screen.findByText(/The result is not known/);
    await create();

    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(created.dispatchId);
    });
    expect(sentCommand(createDispatch, 1)).toEqual(sentCommand(createDispatch, 0));
  });

  it('FGD-T11 TC1 a code typed in the scan box without Enter stops the save', async () => {
    const { send } = renderForm();
    await fillHeader();
    await userEvent.type(screen.getByRole('textbox', { name: 'Scan or type a unit code' }), 'C1');

    await create();

    expect(screen.getByText(/The code C1 was typed but not entered/)).toBeDefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('FGD-T11 TC1 totals show the number of units and the pieces they hold', async () => {
    renderForm();
    await scanUnit('C1');

    expect(await screen.findByText(/Units: 1/)).toBeDefined();
    expect(screen.getByText(/Pieces: 200/)).toBeDefined();
  });

  it('#1040 TC4 a pallet that holds only packages shows their items and pieces on its row and in both totals', async () => {
    renderForm({
      view: unitView('P1', 1, {
        typeKey: 'pallet',
        contents: [],
        nestedContents: [stockLine(2), stockLine(3)],
      }),
    });

    await scanUnit('P1');

    const units = await screen.findByRole('table', { name: 'Units on this dispatch' });
    expect(within(units).getByRole('cell', { name: 'item_2, item_3' })).toBeDefined();
    expect(within(units).getAllByRole('cell', { name: /^200\b/ })).toHaveLength(2);
    expect(screen.getByText(/Pieces: 200/)).toBeDefined();
  });

  it('#1040 TC5 a pallet with stock of its own and in packages counts each once', async () => {
    renderForm({
      view: unitView('P1', 1, {
        typeKey: 'pallet',
        contents: [stockLine(2)],
        nestedContents: [stockLine(3), stockLine(4)],
      }),
    });

    await scanUnit('P1');

    expect(await screen.findByText(/Pieces: 300/)).toBeDefined();
  });

  it('#462 TC3 the delivery note the clerk types goes on the dispatch', async () => {
    const { send } = renderForm();
    await fillHeader();
    await userEvent.type(screen.getByRole('textbox', { name: /^Delivery note/ }), 'DN-1140');
    await scanUnit('C1');
    await screen.findByRole('table', { name: 'Units on this dispatch' });

    await create();

    await vi.waitFor(() => {
      expect(sentCommand(send).deliveryNoteRef).toBe('DN-1140');
    });
  });

  it('#462 TC3 a dispatch can go without a delivery note', async () => {
    const { send } = renderForm();
    await fillHeader();
    await scanUnit('C1');
    await screen.findByRole('table', { name: 'Units on this dispatch' });

    await create();

    await vi.waitFor(() => {
      expect(sentCommand(send).deliveryNoteRef).toBeNull();
    });
  });

  it('#462 TC4 a delivery note that is too long says how many characters are allowed', async () => {
    const { send } = renderForm();
    await fillHeader();
    changeText(/^Delivery note/, 'D'.repeat(101));

    await create();

    expect(screen.getByRole('textbox', { name: /^Delivery note/ })).toHaveAccessibleDescription(
      'Use at most 100 characters.',
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('#1029 TC1 each required field left empty shows its own words', async () => {
    const { send } = renderForm();

    await create();

    expect(screen.getByRole('textbox', { name: 'Vehicle' })).toHaveAccessibleDescription(
      'Type the vehicle number.',
    );
    expect(screen.getByRole('textbox', { name: 'Driver' })).toHaveAccessibleDescription(
      'Type the driver name.',
    );
    expect(screen.getByRole('textbox', { name: 'Customer' })).toHaveAccessibleDescription(
      'Type the customer name.',
    );
    expect(screen.getByRole('textbox', { name: 'Customer reference' })).toHaveAccessibleDescription(
      'Type the customer reference.',
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('#1029 TC2 text that is too long shows how many characters are allowed', async () => {
    renderForm();
    await fillHeader();
    changeText('Vehicle', 'V'.repeat(31));
    changeText(/^Seal/, 'S'.repeat(101));

    await create();

    expect(screen.getByRole('textbox', { name: 'Vehicle' })).toHaveAccessibleDescription(
      'Use at most 30 characters.',
    );
    expect(screen.getByRole('textbox', { name: /^Seal/ })).toHaveAccessibleDescription(
      'Use at most 100 characters.',
    );
  });

  it('#1029 TC2 text with a character that cannot be saved shows plain words', async () => {
    renderForm();
    await fillHeader();
    changeText('Driver', 'Rahul\u0000K');

    await create();

    expect(screen.getByRole('textbox', { name: 'Driver' })).toHaveAccessibleDescription(
      'This text has a character that cannot be saved. Delete it and type it again.',
    );
  });
});
