import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import {
  chooseSupplier,
  fillIn,
  memoryApi,
  openScreen,
  quantityOf,
  saveButton,
  tickLine,
  wholeUnitLine,
} from './new-expected-receipt-fixtures';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const lengthLine = 'PO-0013 line 2';
const addPackage = (line = wholeUnitLine) =>
  userEvent.click(screen.getByRole('button', { name: `Add package to ${line}` }));
const boxOf = (column: string, number: number, line = wholeUnitLine) =>
  screen.getByRole('textbox', { name: `${column} of package ${number}, ${line}` });
const type = (column: string, number: number, value: string) =>
  fireEvent.change(boxOf(column, number), { target: { value } });
const typeOf = (number: number) =>
  screen.getByRole('combobox', { name: `Type of package ${number}, ${wholeUnitLine}` });

async function pickType(number: number, label: string) {
  fireEvent.mouseDown(typeOf(number));
  const option = (await screen.findAllByTitle(label)).at(-1);
  if (!option) throw new Error(`No package type ${label} is offered.`);
  await userEvent.click(option);
}

async function enterPackage(number: number, quantity: string) {
  await addPackage();
  type('Package number', number, `BX-${number}`);
  type('Quantity', number, quantity);
  await pickType(number, 'Box');
}

describe('packages of a chosen order line', () => {
  it('#39 TC1 three packages of 4 make the line 12 and are sent with their lots and weights', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    const { onSaved } = openScreen(api);
    await fillIn();
    for (const number of [1, 2, 3]) {
      await enterPackage(number, '4');
    }
    type('Lot', 1, 'LOT-7');
    type('Net weight', 1, '10.5');
    type('Gross weight', 1, '11');

    expect(quantityOf(wholeUnitLine)).toHaveValue('12');
    expect(quantityOf(wholeUnitLine)).toHaveAttribute('readonly');
    await userEvent.click(saveButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const [command] = save.mock.calls[0] ?? [];
    const plain = {
      typeKey: 'box',
      lotCode: null,
      quantity: { value: '4', unit: 'H87' },
      netWeight: null,
      grossWeight: null,
      attributes: [],
    };
    expect(command?.lines[0]?.quantity).toEqual({ value: '12', unit: 'H87' });
    expect(command?.lines[0]?.units).toEqual([
      {
        ...plain,
        label: 'BX-1',
        lotCode: 'LOT-7',
        netWeight: { value: '10.5', unit: 'KGM' },
        grossWeight: { value: '11', unit: 'KGM' },
      },
      { ...plain, label: 'BX-2' },
      { ...plain, label: 'BX-3' },
    ]);
  });

  it('#39 TC1 without its last package the line has the earlier typed quantity again', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await enterPackage(1, '4');

    await userEvent.click(
      screen.getByRole('button', { name: `Remove package 1, ${wholeUnitLine}` }),
    );

    expect(quantityOf(wholeUnitLine)).toHaveValue('100');
    expect(quantityOf(wholeUnitLine)).not.toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: `Add package to ${wholeUnitLine}` })).toHaveFocus();
  });

  it('#39 TC2 2.5 in a unit without decimals is refused at the package', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addPackage();
    expect(saveButton()).toBeEnabled();

    type('Quantity', 1, '2.5');

    expect(boxOf('Quantity', 1)).toHaveAccessibleDescription('pcs allows at most 0 decimals.');
    expect(saveButton()).toBeDisabled();
  });

  it('#39 TC2 a quantity that cannot be declared is a dash in the heading, not a figure', async () => {
    const tooLongToShow = `0.${'0'.repeat(100)}1`;
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    expect(screen.getByText('100 pcs of 120 pcs')).toBeInTheDocument();

    fireEvent.change(quantityOf(wholeUnitLine), { target: { value: tooLongToShow } });
    expect(screen.getByText('— of 120 pcs')).toBeInTheDocument();

    await addPackage();
    type('Quantity', 1, tooLongToShow);
    expect(screen.getByText('— of 120 pcs')).toBeInTheDocument();
  });

  it('#39 TC2 a weight with more decimals than its unit allows is refused', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addPackage();

    type('Net weight', 1, '1.2345');

    expect(boxOf('Net weight', 1)).toHaveAccessibleDescription('kg allows at most 3 decimals.');
    expect(saveButton()).toBeDisabled();
  });

  it('#39 TC3 a gross weight below the net weight is refused until it is corrected', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addPackage();
    type('Net weight', 1, '10');

    type('Gross weight', 1, '9.9');
    expect(boxOf('Gross weight', 1)).toHaveAccessibleDescription(
      'The gross weight is less than the net weight.',
    );
    expect(saveButton()).toBeDisabled();

    type('Gross weight', 1, '10');
    expect(saveButton()).toBeEnabled();
  });

  it('#39 TC3 a package number used on another line is refused', async () => {
    openScreen(memoryApi());
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await tickLine(lengthLine);
    await addPackage(wholeUnitLine);
    await addPackage(lengthLine);
    type('Package number', 1, 'BX-1');

    fireEvent.change(boxOf('Package number', 1, lengthLine), { target: { value: ' BX-1' } });

    expect(boxOf('Package number', 1, lengthLine)).toHaveAccessibleDescription(
      'This package number is already on this receipt.',
    );
    expect(saveButton()).toBeDisabled();
  });

  it('#39 TC2 an empty package is asked for its number, type and quantity on save', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    openScreen(api);
    await fillIn();
    await addPackage();

    await userEvent.click(saveButton());

    expect(boxOf('Package number', 1)).toHaveAccessibleDescription(/^Enter a package number/);
    expect(typeOf(1)).toHaveAccessibleDescription('Choose a package type.');
    expect(boxOf('Quantity', 1)).toHaveAccessibleDescription(/^Enter a number above zero/);
    expect(quantityOf(wholeUnitLine)).toHaveAccessibleDescription(
      'Enter the quantity of each package.',
    );
    expect(save).not.toHaveBeenCalled();
  });
});

describe('what the packages need', () => {
  it.each([
    { reason: 'there are none', read: () => Promise.resolve({ rows: [] }) },
    { reason: 'they cannot be read', read: () => Promise.reject(new Error('No network.')) },
  ])('#39 TC4 says package types are not set up when $reason', async ({ read }) => {
    const api = memoryApi();
    vi.spyOn(api, 'packageTypes').mockImplementation(read);
    openScreen(api);
    await chooseSupplier();
    await tickLine(wholeUnitLine);

    expect(await screen.findByText(/^Package types are not set up/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add package/ })).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it('#39 TC1 without a weight unit the weights are off and the rest can be entered', async () => {
    const retry = vi.fn();
    openScreen(memoryApi(), { weightUnits: { load: { kind: 'failed' }, retry } });
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addPackage();

    expect(boxOf('Net weight', 1)).toBeDisabled();
    expect(boxOf('Quantity', 1)).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe('a refusal of the packages', () => {
  it('#39 TC5 packages that do not add up are named by the line', async () => {
    const api = memoryApi();
    const { packagesDoNotAddUp } = purchasingCommandErrors;
    vi.spyOn(api, 'saveExpectedReceipt').mockResolvedValue({
      ok: false,
      failure: {
        ...packagesDoNotAddUp,
        fields: [{ field: 'lines.0.quantity', message: packagesDoNotAddUp.message }],
      },
    });
    openScreen(api);
    await fillIn();
    await enterPackage(1, '4');

    await userEvent.click(saveButton());

    await waitFor(() =>
      expect(quantityOf(wholeUnitLine)).toHaveAccessibleDescription(packagesDoNotAddUp.message),
    );
  });

  it('#39 TC5 a refused package goes with its row, not to the next one', async () => {
    const api = memoryApi();
    const { packageTypeUnknown } = purchasingCommandErrors;
    vi.spyOn(api, 'saveExpectedReceipt').mockResolvedValue({
      ok: false,
      failure: {
        ...packageTypeUnknown,
        fields: [{ field: 'lines.0.units.0.typeKey', message: packageTypeUnknown.message }],
      },
    });
    openScreen(api);
    await fillIn();
    await enterPackage(1, '4');
    await enterPackage(2, '4');
    await userEvent.click(saveButton());
    await waitFor(() => expect(typeOf(1)).toHaveAccessibleDescription(packageTypeUnknown.message));

    await userEvent.click(
      screen.getByRole('button', { name: `Remove package 1, ${wholeUnitLine}` }),
    );

    expect(boxOf('Package number', 1)).toHaveValue('BX-2');
    expect(typeOf(1)).not.toHaveAccessibleDescription();
  });
});

describe('accessibility of the packages', () => {
  it.each(['light', 'dark'] as const)('#39 TC6 has no axe violations in %s', async (scheme) => {
    const { container } = openScreen(memoryApi(), { colorScheme: scheme });
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addPackage();
    type('Quantity', 1, '2.5');
    const table = screen.getByRole('table', { name: `Packages of ${wholeUnitLine}` });
    expect(within(table).getByRole('alert')).toBeInTheDocument();

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });
});
