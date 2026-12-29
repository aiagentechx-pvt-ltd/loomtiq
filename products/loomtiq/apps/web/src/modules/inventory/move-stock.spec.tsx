import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { transferCommandSchema } from '@loomtiq/contracts';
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
  lineId,
  looseLine,
  looseName,
  movedKeyId,
  movementId,
  openLine,
  page,
  stockTable,
  StoreStock,
  targetPlace,
  unitCode,
  unitLine,
} from './stock-change-fixtures';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

async function openMoveDialog(name: string) {
  const card = await openLine(name);
  fireEvent.click(card.getByRole('button', { name: 'Move' }));
  return dialog();
}

async function choosePlace() {
  const place = (await dialog()).getByRole('combobox', { name: 'Move to' });
  fireEvent.mouseDown(place);
  fireEvent.click(await screen.findByTitle(targetPlace.path));
}

async function pressMove() {
  // A button that was busy keeps its spinner here, and the spinner's name with it.
  fireEvent.click((await dialog()).getByRole('button', { name: /Move$/ }));
}

describe('moving stock from the stock page', () => {
  it('#1765 TC1 moves part of a line', async () => {
    const store = new StoreStock([looseLine]);
    render(page(store, changesOf(store)));

    const form = await openMoveDialog(looseName);
    const quantity = form.getByRole('textbox', { name: /^Quantity/ });
    expect(quantity).toHaveValue('100');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '40');
    await choosePlace();
    await pressMove();

    expect(await screen.findByText(`${looseName} was moved`)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const rows = within(await stockTable())
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(
        new RegExp(`${quantityText({ value: '60', unit: 'MTR' })}${looseLine.location.code}`),
      ),
      expect.stringMatching(
        new RegExp(`${quantityText({ value: '40', unit: 'MTR' })}${targetPlace.code}`),
      ),
    ]);
    const card = within(await screen.findByRole('region', { name: looseName }));
    expect(await card.findByText(targetPlace.path)).toBeInTheDocument();
    const history = await card.findByRole('region', { name: 'History' });
    expect(await within(history).findAllByRole('listitem')).toHaveLength(1);
  });

  it('#1834 TC10 reads the groups again after a move', async () => {
    const store = new StoreStock([looseLine]);
    render(page(store, changesOf(store)));
    await stockTable();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Group by' }));
    fireEvent.click(await screen.findByTitle('Place'));
    fireEvent.click(await screen.findByRole('button', { name: `Open ${looseLine.location.code}` }));

    await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();

    expect(
      await screen.findByRole('button', { name: `Open ${targetPlace.code}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Open ${looseLine.location.code}` })).toBeNull();
  });

  it('#1765 TC1 fills in the available quantity the server gives, not one worked out here', async () => {
    const line = {
      ...looseLine,
      reserved: { value: '25', unit: 'MTR' },
      availableToPromise: { value: '70', unit: 'MTR' },
    };
    const store = new StoreStock([line]);
    render(page(store, changesOf(store)));

    const form = await openMoveDialog(looseName);

    expect(form.getByRole('textbox', { name: /^Quantity/ })).toHaveValue('70');
    expect(form.getByText(/^On hand: 100.* Reserved: 25/)).toBeInTheDocument();
  });

  it('#1765 TC2 moves the whole unit', async () => {
    const parent = { id: movedKeyId, code: 'PAL-9', typeKey: 'pallet' };
    const store = new StoreStock([unitLine], { parent });
    const changes = changesOf(store);
    const transferUnits = vi.spyOn(changes.unitCommands, 'transferUnits');
    render(page(store, changes));

    const form = await openMoveDialog(unitCode);
    expect(
      form.getByText(`Everything in ${unitCode} goes with it. It leaves PAL-9.`),
    ).toBeInTheDocument();
    expect(form.queryByRole('textbox', { name: /^Quantity/ })).toBeNull();
    await choosePlace();
    await pressMove();

    expect(await screen.findByText(`${unitCode} was moved`)).toBeInTheDocument();
    expect(transferUnits.mock.calls[0]?.[0].lines).toEqual([
      { handlingUnitId: unitLine.handlingUnit?.id, toLocationId: targetPlace.id },
    ]);
  });

  it('#1765 TC3 keeps the form after a refusal', async () => {
    const words = 'The zone of this place does not take this stock.';
    const fetchImpl: FetchStub = vi.fn(() =>
      Promise.resolve(refusalAt('lines.0.toLocationId', words)),
    );
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));

    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();

    expect(await form.findByText(words)).toBeInTheDocument();
    expect(form.getByRole('textbox', { name: /^Quantity/ })).toHaveValue('100');
    expect(form.getByText(targetPlace.path)).toBeInTheDocument();
    expect(form.getByRole('button', { name: /Move$/ })).toBeEnabled();
  });

  it('#1765 TC4 locks a move without an answer and sends the same command again from the dialog', async () => {
    const fetchImpl: FetchStub = vi.fn(() => Promise.resolve(busyGateway()));
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));

    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    expect(await form.findByText(unknownWords)).toBeInTheDocument();
    expect(form.getByRole('combobox', { name: 'Move to' })).toBeDisabled();
    await pressMove();

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#1765 TC4 posts a repeated move once: the page sends the same command after the dialog is closed', async () => {
    const store = new StoreStock([looseLine]);
    const fetchImpl: FetchStub = vi.fn<typeof fetch>().mockResolvedValueOnce(busyGateway());
    render(page(store, changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    await form.findByText(unknownWords);
    fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
    expect((await openLine(looseName)).getByRole('button', { name: 'Move' })).toBeDisabled();

    const result = await store.transfer(transferCommandSchema.parse(bodyOf(fetchImpl, 0)));
    fetchImpl.mockResolvedValueOnce(Response.json({ ['data']: result }));
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(`${looseName} was moved`)).toBeInTheDocument();
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#1765 keeps the dialog open while its move is on the way', async () => {
    const fetchImpl: FetchStub = vi.fn(() => new Promise<Response>(() => undefined));
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();

    fireEvent.click(form.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('#1765 names the stock and reads the open line again when a move sent again is refused', async () => {
    const words = 'There is not enough stock.';
    const store = new StoreStock([looseLine]);
    const fetchImpl: FetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(busyGateway())
      .mockResolvedValueOnce(refusalAt('lines.0.quantity', words));
    render(page(store, changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    await form.findByText(unknownWords);
    fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
    const readLine = vi.spyOn(store, 'stockLine');

    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.getByText(`Move ${looseName}`)).toBeInTheDocument();
    await waitFor(() => expect(readLine).toHaveBeenCalledWith(looseLine.stockKeyId));
  });

  it('#1765 TC4 offers a move without an answer again after a reload', async () => {
    const fetchImpl: FetchStub = vi.fn(() => Promise.resolve(busyGateway()));
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    await form.findByText(unknownWords);
    cleanup();

    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));
    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  /** Leaves one move without an answer and closes the page; returns its entry in the browser. */
  async function leaveMoveUnanswered(fetchImpl: FetchStub) {
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    await form.findByText(unknownWords);
    cleanup();
    const entryKey = localStorage.key(0) ?? '';
    return { entryKey, entry: JSON.parse(localStorage.getItem(entryKey) ?? '{}') };
  }

  it('#1765 TC4 offers the next move without an answer beside the success of the first', async () => {
    const fetchImpl: FetchStub = vi.fn(() => Promise.resolve(busyGateway()));
    const { entryKey, entry } = await leaveMoveUnanswered(fetchImpl);
    localStorage.setItem(`${entryKey}-other-tab`, JSON.stringify(entry));
    const store = new StoreStock([looseLine]);
    render(page(store, changesOf(store)));

    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(`${looseName} was moved`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send it again$/ })).toBeInTheDocument();
  });

  it('#1765 TC4 sends a lost move again also beside an older one that can no longer be sent', async () => {
    const fetchImpl: FetchStub = vi.fn(() => Promise.resolve(busyGateway()));
    const { entryKey } = await leaveMoveUnanswered(fetchImpl);
    const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
    localStorage.setItem(entryKey, JSON.stringify({ sentAt: eightDaysAgo }));
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));
    const form = await openMoveDialog(looseName);
    await choosePlace();
    await pressMove();
    await form.findByText(unknownWords);

    fireEvent.click(form.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('button', { name: 'Send it again' })).toBeInTheDocument();
  });

  it('#1765 reads the open line again when its stock moves onto that same line', async () => {
    const store = new StoreStock([looseLine]);
    const changes = changesOf(store);
    vi.spyOn(changes.commands, 'transfer').mockResolvedValue({
      commandId: movedKeyId,
      movementId,
      lineIds: [lineId],
      lines: [{ lineId, fromStockKeyId: looseLine.stockKeyId, toStockKeyId: looseLine.stockKeyId }],
    });
    render(page(store, changes));
    await openMoveDialog(looseName);
    await choosePlace();
    const readLine = vi.spyOn(store, 'stockLine');

    await pressMove();

    await screen.findByText(`${looseName} was moved`);
    await waitFor(() => expect(readLine).toHaveBeenCalledWith(looseLine.stockKeyId));
  });

  it('#1765 TC5 needs the transfer permission', async () => {
    render(page(new StoreStock([looseLine])));

    const move = (await openLine(looseName)).getByRole('button', { name: 'Move' });

    expect(move).toBeDisabled();
    expect(move).toHaveAccessibleDescription('Move is off: it needs access to transfer stock');
  });

  it.each([
    {
      stock: 'loose stock',
      name: looseName,
      store: () => new StoreStock([{ ...looseLine, statusReason: 'awaiting_qc' }]),
    },
    {
      stock: 'a unit that holds such a line',
      name: unitCode,
      store: () =>
        new StoreStock([unitLine], {
          nestedContents: [{ ...looseLine, statusReason: 'awaiting_qc' }],
        }),
    },
  ])('#1765 leaves $stock that waits for quality where it is', async ({ name, store }) => {
    const stock = store();
    render(page(stock, changesOf(stock)));

    const move = (await openLine(name)).getByRole('button', { name: 'Move' });

    expect(move).toBeDisabled();
    expect(move).toHaveAccessibleDescription(/waits for quality/);
  });

  it('#1765 does not send an amount that is not a number', async () => {
    const fetchImpl: FetchStub = vi.fn();
    render(page(new StoreStock([looseLine]), changesOver(fetchImpl)));

    const form = await openMoveDialog(looseName);
    await userEvent.type(form.getByRole('textbox', { name: /^Quantity/ }), 'x');
    await choosePlace();
    await pressMove();

    expect(await form.findByText(/Enter a quantity above zero/)).toBeInTheDocument();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
