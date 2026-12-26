import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeStatusCommandSchema, type StockLine } from '@loomtiq/contracts';
import { quantityText } from '@loomtiq/ui/form';
import {
  bodyOf,
  busyGateway,
  refusalAt,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';
import {
  changesOf,
  changesOver,
  dialog,
  looseLine,
  looseName,
  movedKeyId,
  openLine,
  page,
  stockTable,
  StoreStock,
  unitCode,
  unitLine,
} from './stock-change-fixtures';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const heldLine: StockLine = {
  ...looseLine,
  status: 'quality_hold',
  statusReason: 'damage_suspected',
  availableToPromise: null,
};
const awaitingLine: StockLine = { ...heldLine, statusReason: 'awaiting_qc' };

async function openDialog(name: string, action: 'Put on hold' | 'Release') {
  fireEvent.click((await openLine(name)).getByRole('button', { name: action }));
  return dialog();
}

async function chooseReason() {
  fireEvent.mouseDown(await (await dialog()).findByRole('combobox', { name: 'Reason' }));
  fireEvent.click(await screen.findByTitle('Damage suspected'));
}

async function press(action: 'Put on hold' | 'Release') {
  // A button that was busy keeps its spinner here, and the spinner's name with it.
  fireEvent.click((await dialog()).getByRole('button', { name: new RegExp(`${action}$`) }));
}

describe('holding and releasing stock from the stock page', () => {
  it('#1766 TC1 holds loose stock', async () => {
    const store = new StoreStock([looseLine]);
    render(page(store, changesOf(store)));

    const form = await openDialog(looseName, 'Put on hold');
    const quantity = form.getByRole('textbox', { name: /^Quantity/ });
    expect(quantity).toHaveValue('100');
    expect(form.getByRole('button', { name: 'Put on hold' })).toBeDisabled();
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '40');
    await chooseReason();
    await press('Put on hold');

    expect(await screen.findByText(`${looseName} was put on hold`)).toBeInTheDocument();
    const rows = within(await stockTable())
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(quantityText({ value: '60', unit: 'MTR' }));
    const [, held] = rows;
    if (held === undefined) throw new Error('The held part has no row.');
    expect(held).toHaveTextContent(quantityText({ value: '40', unit: 'MTR' }));
    fireEvent.click(within(held).getByRole('button', { name: /^ITEM-/ }));
    const card = within(await screen.findByRole('region', { name: looseName }));
    expect(await card.findByRole('button', { name: 'Release' })).toBeEnabled();
    expect(card.getByText('Damage suspected', { exact: true })).toBeInTheDocument();
    const history = await card.findByRole('region', { name: 'History' });
    expect(await within(history).findByText(/ · Damage suspected/)).toBeInTheDocument();
  });

  it('#1766 TC2 holds the whole unit', async () => {
    const store = new StoreStock([unitLine]);
    const changes = changesOf(store);
    const changeUnitStatus = vi.spyOn(changes.unitCommands, 'changeUnitStatus');
    render(page(store, changes));

    const form = await openDialog(unitCode, 'Put on hold');
    expect(
      form.getByText(`All available stock in ${unitCode} is put on hold.`),
    ).toBeInTheDocument();
    expect(form.queryByRole('textbox', { name: /^Quantity/ })).toBeNull();
    await chooseReason();
    await press('Put on hold');

    expect(await screen.findByText(`${unitCode} was put on hold`)).toBeInTheDocument();
    expect(changeUnitStatus.mock.calls[0]?.[0]).toMatchObject({
      change: 'hold',
      reasonCode: 'damage_suspected',
      lines: [{ handlingUnitId: unitLine.handlingUnit?.id }],
    });
  });

  it('#1766 TC3 releases held stock', async () => {
    const store = new StoreStock([{ ...heldLine, handlingUnit: unitLine.handlingUnit }]);
    render(page(store, changesOf(store)));

    const form = await openDialog(unitCode, 'Release');
    expect(form.queryByRole('combobox', { name: 'Reason' })).toBeNull();
    await press('Release');

    expect(await screen.findByText(`${unitCode} was released`)).toBeInTheDocument();
    const card = within(await screen.findByRole('region', { name: unitCode }));
    expect(await card.findByRole('button', { name: 'Put on hold' })).toBeEnabled();
    const history = await card.findByRole('region', { name: 'History' });
    const [released] = await within(history).findAllByRole('listitem');
    expect(released).toHaveTextContent(/^Status changed .* · Hold released/);
    const { rows } = await store.ledger({ stockKeyId: movedKeyId, pageSize: 1 });
    const [movement] = rows;
    if (movement === undefined) throw new Error('The release has no movement.');
    expect(released).toHaveTextContent(movement.postedBy.name);
  });

  it('#1766 TC3 releases part of a held loose line', async () => {
    const store = new StoreStock([heldLine]);
    const changes = changesOf(store);
    const changeStatus = vi.spyOn(changes.commands, 'changeStatus');
    render(page(store, changes));

    const form = await openDialog(looseName, 'Release');
    const quantity = form.getByRole('textbox', { name: /^Quantity/ });
    expect(quantity).toHaveValue('100');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '30');
    await press('Release');

    expect(await screen.findByText(`${looseName} was released`)).toBeInTheDocument();
    expect(changeStatus.mock.calls[0]?.[0]).toMatchObject({
      reasonCode: 'hold_released',
      lines: [
        {
          stockKeyId: heldLine.stockKeyId,
          quantity: { value: '30', unit: 'MTR' },
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    });
  });

  it.each([
    { stock: 'a line', name: looseName, store: () => new StoreStock([awaitingLine]) },
    {
      stock: 'a unit that holds such a line',
      name: unitCode,
      store: () =>
        new StoreStock(
          [{ ...unitLine, status: 'quality_hold', statusReason: 'damage_suspected' }],
          {
            nestedContents: [awaitingLine],
          },
        ),
    },
  ])('#1766 TC4 leaves the stock of quality to quality: $stock', async ({ name, store }) => {
    const stock = store();
    const onOpenInspection = vi.fn();
    render(page(stock, { ...changesOf(stock), onOpenInspection }));

    fireEvent.click((await openLine(name)).getByRole('button', { name: 'Release' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onOpenInspection).toHaveBeenCalledWith(awaitingLine);
  });

  it('#1766 TC4 says that quality releases the stock to a person without access to inspections', async () => {
    const store = new StoreStock([awaitingLine]);
    render(page(store, changesOf(store)));

    const card = await openLine(looseName);

    expect(card.getByText('Waits for quality')).toBeInTheDocument();
    const release = card.getByRole('button', { name: 'Release' });
    expect(release).toBeDisabled();
    expect(release).toHaveAccessibleDescription(/waits for quality/);
  });

  it('#1766 TC5 shows the refusal during a count', async () => {
    const words = 'This place is being counted.';
    const fetchImpl: FetchStub = vi.fn(() =>
      Promise.resolve(refusalAt('lines.0.stockKeyId', words)),
    );
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));

    const form = await openDialog(looseName, 'Put on hold');
    await chooseReason();
    await press('Put on hold');

    expect(await form.findByText(words)).toBeInTheDocument();
    expect(form.getByText('Damage suspected')).toBeInTheDocument();
    expect(form.getByRole('button', { name: /Put on hold$/ })).toBeEnabled();
  });

  it('#1766 TC6 posts a repeated hold once', async () => {
    const store = new StoreStock([looseLine]);
    const fetchImpl: FetchStub = vi.fn<typeof fetch>().mockResolvedValueOnce(busyGateway());
    render(page(store, changesOver(fetchImpl)));
    const form = await openDialog(looseName, 'Put on hold');
    await chooseReason();
    await press('Put on hold');
    await form.findByText(unknownWords);
    fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
    const card = await openLine(looseName);
    expect(card.getByRole('button', { name: 'Put on hold' })).toHaveAccessibleDescription(
      'The result of the last change is not known. Send it again first.',
    );
    expect(card.getByRole('button', { name: 'Move' })).toBeDisabled();

    const { commandId, movementId, lineIds } = await store.changeStatus(
      changeStatusCommandSchema.parse(bodyOf(fetchImpl, 0)),
    );
    fetchImpl.mockResolvedValueOnce(
      Response.json({ ['data']: { commandId, movementId, lineIds } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(`${looseName} was put on hold`)).toBeInTheDocument();
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it.each([
    { stock: 'loose stock', name: looseName, line: looseLine },
    { stock: 'a whole unit', name: unitCode, line: unitLine },
  ])('#1766 TC6 offers a hold of $stock again after a reload', async ({ name, line }) => {
    const fetchImpl: FetchStub = vi.fn(() => Promise.resolve(busyGateway()));
    render(page(new StoreStock([line]), changesOver(fetchImpl)));
    const form = await openDialog(name, 'Put on hold');
    await chooseReason();
    await press('Put on hold');
    await form.findByText(unknownWords);
    cleanup();

    render(page(new StoreStock([line]), changesOver(fetchImpl)));
    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#1766 TC7 keeps adjusting turned off', async () => {
    const store = new StoreStock([looseLine]);
    render(page(store, changesOf(store)));

    const adjust = (await openLine(looseName)).getByRole('button', { name: 'Adjust' });

    expect(adjust).toBeDisabled();
    expect(adjust).toHaveAccessibleDescription('Adjust is off: it waits for approvals');
  });

  it('#1766 needs the status permission, also beside the transfer permission', async () => {
    const store = new StoreStock([looseLine]);
    render(page(store, { ...changesOf(store), canChangeStatus: false }));

    const card = await openLine(looseName);

    expect(card.getByRole('button', { name: 'Move' })).toBeEnabled();
    expect(card.getByRole('button', { name: 'Put on hold' })).toHaveAccessibleDescription(
      /needs access to change the status of stock/,
    );
  });

  it('#1766 does not hold blocked stock', async () => {
    const store = new StoreStock([{ ...looseLine, status: 'blocked' }]);
    render(page(store, changesOf(store)));

    const hold = (await openLine(looseName)).getByRole('button', { name: 'Put on hold' });

    expect(hold).toBeDisabled();
    expect(hold).toHaveAccessibleDescription(/Only available stock can be put on hold/);
  });

  it('#1766 says so when no hold reasons are set up', async () => {
    const store = new StoreStock([looseLine]);
    vi.spyOn(store, 'holdReasons').mockResolvedValue({ reasons: [] });
    render(page(store, changesOf(store)));

    const form = await openDialog(looseName, 'Put on hold');

    expect(await form.findByText(/No hold reasons are set up/)).toBeInTheDocument();
    expect(form.getByRole('button', { name: 'Put on hold' })).toBeDisabled();
  });

  it('#1766 reads the hold reasons again after a failed read', async () => {
    const store = new StoreStock([looseLine]);
    vi.spyOn(store, 'holdReasons').mockRejectedValueOnce(new Error('The read failed.'));
    render(page(store, changesOf(store)));

    const form = await openDialog(looseName, 'Put on hold');
    fireEvent.click(await form.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(form.getByRole('combobox', { name: 'Reason' })).toBeInTheDocument());
  });
});
