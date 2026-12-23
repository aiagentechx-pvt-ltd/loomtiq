import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchErrors, type DispatchSheet } from '@loomtiq/contracts';
import {
  createShippingSample,
  DispatchBoard,
  MemoryShippingApi,
  useCancelDispatch,
  shippingSampleIds,
  type ShippingApi,
} from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { writeRefusal } from '@loomtiq/write/envelope';

afterEach(cleanup);

interface BoardOptions {
  onNew?: () => void;
  onOpen?: (dispatchId: string) => void;
  cancelApi?: Pick<ShippingApi, 'cancelDispatch'>;
}

function renderBoard(
  api: Pick<ShippingApi, 'dispatches' | 'dispatch'>,
  { onNew = vi.fn(), onOpen = vi.fn(), cancelApi }: BoardOptions = {},
) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchBoard api={api} cancelApi={cancelApi} onNew={onNew} onOpen={onOpen} />
    </UiKitProvider>,
  );
  return { onNew, onOpen };
}

const sampleApi = () => new MemoryShippingApi({ withSampleDispatches: true });

async function dispatchTable() {
  return screen.findByRole('table', { name: 'Dispatches' });
}

describe('dispatch board', () => {
  it('FGD-T10 TC1 shows number, date, customer, reference, vehicle, units and a status word, and the Ready tab hides shipped rows', async () => {
    renderBoard(sampleApi());

    const table = await dispatchTable();
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual([
      'Dispatch',
      'Date',
      'Customer',
      'Customer reference',
      'Vehicle',
      'Units',
      'Status',
    ]);
    const cells = within(within(table).getAllByRole('row')[1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual([
      'DSP-00001',
      '1 Dec 2026',
      'First Customer',
      'CO-1001',
      'TRK-7781',
      '1',
      'Ready',
    ]);
    expect(screen.queryByText('DSP-00002')).toBeNull();
  });

  it('FGD-T10 TC1 the Shipped tab shows shipped rows only and All shows both', async () => {
    renderBoard(sampleApi());
    await dispatchTable();

    await userEvent.click(screen.getByRole('tab', { name: 'Shipped' }));
    expect(await screen.findByText('DSP-00002')).toBeDefined();
    expect(screen.queryByText('DSP-00001')).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(await screen.findByText('DSP-00001')).toBeDefined();
    expect(screen.getByText('DSP-00002')).toBeDefined();
  });

  it('FGD-T10 TC1 a tab with no dispatches says so in words', async () => {
    renderBoard(new MemoryShippingApi());

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
  });

  it('FGD-T10 TC2 a row number opens that dispatch and New dispatch starts one', async () => {
    const { onNew, onOpen } = renderBoard(sampleApi());

    await userEvent.click(await screen.findByRole('button', { name: 'DSP-00001' }));
    await userEvent.click(screen.getByRole('button', { name: 'New dispatch' }));

    expect(onOpen).toHaveBeenCalledWith('0199b2a0-7c31-7abc-8def-400000000001');
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it('FGD-T10 TC1 a list that fails to load offers a retry', async () => {
    const dispatches = vi
      .fn<ShippingApi['dispatches']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ rows: [] });
    renderBoard({ dispatches, dispatch: (id) => sampleApi().dispatch(id) });

    expect(await screen.findByText('The dispatches could not be loaded.')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
  });
});

describe('dispatch board parity', () => {
  it('FGD-PARITY TC1 the tiles count what waits at the gate, its units and what has left, whichever tab is open', async () => {
    renderBoard(sampleApi());
    await dispatchTable();

    const tiles = screen.getByText('Waiting at the gate').closest('div')?.parentElement;
    expect(tiles?.textContent).toContain('Waiting at the gate1');
    expect(tiles?.textContent).toContain('Units waiting1');
    expect(tiles?.textContent).toContain('Gone through the gate1');
  });

  it('FGD-PARITY TC2 the search box narrows the rows by number, customer, reference or vehicle and says so when nothing matches', async () => {
    renderBoard(sampleApi());
    await dispatchTable();
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    const search = screen.getByRole('textbox');

    await userEvent.type(search, 'co-1002 trk');
    expect(screen.queryByRole('button', { name: 'DSP-00001' })).toBeNull();
    expect(screen.getByRole('button', { name: 'DSP-00002' })).toBeDefined();

    await userEvent.type(search, ' nothing');
    expect(await screen.findByText('No dispatch matches this search.')).toBeDefined();
  });

  it('FGD-PARITY TC3 the detail card shows the first row, follows a clicked row and opens that dispatch', async () => {
    const { onOpen } = renderBoard(sampleApi());
    await dispatchTable();
    expect(await screen.findByRole('region', { name: 'DSP-00001 · First Customer' })).toBeDefined();
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));

    await userEvent.click(within(await dispatchTable()).getByText('CO-1002'));
    const card = await screen.findByRole('region', { name: 'DSP-00002 · First Customer' });
    expect(within(card).getByText('Gone through the gate')).toBeDefined();
    await userEvent.click(within(card).getByRole('button', { name: 'Open dispatch' }));

    expect(onOpen).toHaveBeenCalledWith('0199b2a0-7c31-7abc-8def-400000000002');
  });

  it('FGD-PARITY TC8 a ready dispatch older than the newest page of every status still shows on the Ready tab, because that tab asks for its own status', async () => {
    const { rows } = await sampleApi().dispatches();
    const [shippedRow] = rows.filter((row) => row.status === 'shipped');
    const [readyRow] = rows.filter((row) => row.status === 'ready');
    if (!shippedRow || !readyRow) {
      throw new Error('The sample has no ready and shipped dispatch.');
    }
    const dispatches = vi.fn<ShippingApi['dispatches']>((status) =>
      Promise.resolve({ rows: status === 'ready' ? [readyRow] : [shippedRow] }),
    );
    renderBoard({ dispatches, dispatch: (id) => sampleApi().dispatch(id) });

    expect(await screen.findByRole('button', { name: 'DSP-00001' })).toBeDefined();
    expect(dispatches).toHaveBeenCalledWith('ready');
  });
});

describe('dispatch board detail card', () => {
  /** The sample board, with every read of a sheet recorded and answered by `answer`. */
  function boardWithSheets(answer?: ShippingApi['dispatch']) {
    const memory = sampleApi();
    const dispatch = vi.fn<ShippingApi['dispatch']>(answer ?? ((id) => memory.dispatch(id)));
    renderBoard({ dispatches: (status) => memory.dispatches(status), dispatch });
    return { dispatch };
  }

  const readyCard = () => screen.findByRole('region', { name: 'DSP-00001 · First Customer' });

  it('#461 TC1 the card names the driver, the seal and the delivery note of the selected dispatch', async () => {
    boardWithSheets();
    const card = await readyCard();

    expect((await within(card).findByText('Driver')).nextElementSibling?.textContent).toBe(
      'Rahul K',
    );
    expect(within(card).getByText('Seal').nextElementSibling?.textContent).toBe('—');
    expect(within(card).getByText('Delivery note').nextElementSibling?.textContent).toBe('DN-1140');
  });

  it('#461 TC2 the card adds up each item: how many named units carry it and how much there is', async () => {
    const { ready } = createShippingSample();
    const [line] = ready.lines;
    if (!line) {
      throw new Error('The sample dispatch has no line.');
    }
    const otherUnit = { id: '0199b2a0-7c31-7abc-8def-450000000002', code: 'C2' };
    const itemB = { id: '0199b2a0-7c31-7abc-8def-420000000002', code: 'item_b', name: 'Item B' };
    const large = { id: '0199b2a0-7c31-7abc-8def-480000000001', code: 'L', label: 'L' };
    boardWithSheets(() =>
      Promise.resolve({
        ...ready,
        lines: [
          line,
          { ...line, lineNumber: 2 },
          { ...line, lineNumber: 3, namedUnit: otherUnit },
          { ...line, lineNumber: 4, variant: large },
          { ...line, lineNumber: 5, item: itemB, namedUnit: null },
        ],
      }),
    );

    const items = await within(await readyCard()).findByRole('table', {
      name: 'Items on this dispatch',
    });
    const rows = within(items)
      .getAllByRole('row')
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Item', 'Units', 'Quantity'],
      ['item_a Item A', '2', '36 pcs'],
      ['item_a Item A L', '1', '12 pcs'],
      ['item_b Item B', '—', '12 pcs'],
    ]);
  });

  it('#461 TC3 a sheet that fails to load leaves the facts of the row and offers Try again', async () => {
    const { ready } = createShippingSample();
    const { dispatch } = boardWithSheets();
    dispatch.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(ready);
    const card = await readyCard();

    await userEvent.click(await within(card).findByRole('button', { name: 'Try again' }));

    expect(within(card).getByText('TRK-7781')).toBeDefined();
    expect(await within(card).findByText('Rahul K')).toBeDefined();
    expect(within(card).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('#461 TC4 passing over a row on the way to another reads only the sheet it stops at, once it rests', async () => {
    const { dispatch } = boardWithSheets();
    await userEvent.click(await screen.findByRole('tab', { name: 'All' }));
    const table = within(await dispatchTable());
    await table.findByText('CO-1002');
    const card = await screen.findByRole('region', { name: / · First Customer$/ });
    await within(card).findByText('Driver');
    dispatch.mockClear();
    vi.useFakeTimers();
    try {
      for (const reference of ['CO-1001', 'CO-1002', 'CO-1001']) {
        fireEvent.click(table.getByText(reference));
      }
      await act(() => vi.advanceTimersByTimeAsync(299));
      expect(dispatch).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(dispatch.mock.calls).toEqual([[shippingSampleIds.readyDispatch]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('#461 TC5 a late answer for the row left behind does not show under the row selected now', async () => {
    const { ready, shipped } = createShippingSample();
    let answerReady: (sheet: DispatchSheet) => void = () => undefined;
    const { dispatch } = boardWithSheets((id) =>
      id === shippingSampleIds.readyDispatch
        ? new Promise((resolve) => {
            answerReady = resolve;
          })
        : Promise.resolve({ ...shipped, driverName: 'Second Driver' }),
    );
    await readyCard();
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledWith(ready.dispatchId));
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    await userEvent.click(await within(await dispatchTable()).findByText('CO-1002'));
    const card = await screen.findByRole('region', { name: 'DSP-00002 · First Customer' });
    await within(card).findByText('Second Driver');

    await act(async () => answerReady({ ...ready, driverName: 'First Driver' }));

    expect(within(card).getByText('Second Driver')).toBeDefined();
    expect(screen.queryByText('First Driver')).toBeNull();
  });

  it('#461 TC6 a dispatch that is no longer there says so and offers no Try again', async () => {
    boardWithSheets(() => Promise.resolve(null));
    const card = await readyCard();

    expect((await within(card).findByRole('alert')).textContent).toContain(
      'This dispatch was not found.',
    );
    expect(within(card).queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('dispatch board cancel', () => {
  const cancelButton = () => screen.queryByRole('button', { name: 'Cancel dispatch' });

  it('#980 TC1 Cancel on a ready row asks for a reason, sends the cancel with the version read, and the row leaves the Ready tab', async () => {
    const memory = sampleApi();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>((command) =>
      memory.cancelDispatch(command),
    );
    renderBoard(memory, { cancelApi: { cancelDispatch } });
    await dispatchTable();

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    const confirm = within(dialog).getByRole('button', { name: 'Cancel dispatch' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wrong customer');
    await userEvent.click(confirm);

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
    expect(cancelDispatch).toHaveBeenCalledTimes(1);
    expect(cancelDispatch.mock.calls[0]?.[0]).toMatchObject({
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    });
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    const cancelledRow = (await screen.findByText('CO-1001')).closest('tr');
    expect(within(cancelledRow as HTMLElement).getByText('Cancelled')).toBeDefined();
  });

  it('#980 TC2 a refusal that says the dispatch moved on reloads the board, so Cancel goes away', async () => {
    const memory = sampleApi();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>(async (command) => {
      await memory.cancelDispatch(command);
      return writeRefusal(dispatchErrors.dispatchCancelled);
    });
    renderBoard(memory, { cancelApi: { cancelDispatch } });
    await dispatchTable();

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wrong customer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel dispatch' }));

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
    expect(cancelButton()).toBeNull();
  });

  it('#980 TC2 another refusal stays in the dialog with the server words, and nothing is cancelled', async () => {
    const memory = sampleApi();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>(() =>
      Promise.resolve(writeRefusal(dispatchErrors.dispatchNotFound)),
    );
    renderBoard(memory, { cancelApi: { cancelDispatch } });
    await dispatchTable();

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wrong customer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel dispatch' }));

    expect(await within(dialog).findByText(dispatchErrors.dispatchNotFound.message)).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Cancel dispatch DSP-00001' })).toBeDefined();
  });

  it('#980 TC5 a cancel whose result is not known keeps the dialog open, so a reopened one cannot send a new command id', async () => {
    const memory = sampleApi();
    const cancelDispatch = vi
      .fn<ShippingApi['cancelDispatch']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation((command) => memory.cancelDispatch(command));
    renderBoard(memory, { cancelApi: { cancelDispatch } });
    await dispatchTable();

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wrong customer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel dispatch' }));
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep dispatch' }));
    expect(screen.getByRole('dialog', { name: 'Cancel dispatch DSP-00001' })).toBeDefined();

    await userEvent.click(await within(dialog).findByRole('button', { name: /Cancel dispatch$/ }));
    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
    expect(cancelDispatch).toHaveBeenCalledTimes(2);
    expect(cancelDispatch.mock.calls[1]?.[0]).toEqual(cancelDispatch.mock.calls[0]?.[0]);
  });

  it('#1018 TC1 the cancel dialog offers Keep dispatch and Cancel dispatch by name', async () => {
    const memory = sampleApi();
    renderBoard(memory, { cancelApi: memory });
    await dispatchTable();

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    expect(within(dialog).getByRole('button', { name: 'Keep dispatch' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Cancel dispatch' })).toBeDefined();
  });

  it('#980 TC5 offers no Cancel to a user who may not cancel, nor on a shipped dispatch', async () => {
    const memory = sampleApi();
    renderBoard(memory);
    await dispatchTable();
    expect(cancelButton()).toBeNull();
    cleanup();

    renderBoard(memory, { cancelApi: memory });
    await dispatchTable();
    await userEvent.click(screen.getByRole('tab', { name: 'Shipped' }));
    await screen.findByText('DSP-00002');
    expect(cancelButton()).toBeNull();
  });
});

describe('dispatch board after a refused cancel', () => {
  const alreadyShipped =
    'This dispatch has already gone through the gate, so it cannot be cancelled.';

  /** Opens the cancel dialog of DSP-00001, types a reason and confirms. */
  async function tryToCancel() {
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel dispatch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel dispatch DSP-00001' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wrong customer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel dispatch' }));
    return dialog;
  }

  function boardThatRefuses(refusal: Parameters<typeof writeRefusal>[0]) {
    const memory = sampleApi();
    const cancelDispatch = vi
      .fn<ShippingApi['cancelDispatch']>()
      .mockResolvedValueOnce(writeRefusal(refusal))
      .mockImplementation((command) => memory.cancelDispatch(command));
    renderBoard(memory, { cancelApi: { cancelDispatch } });
  }

  it('#1124 TC1 a dispatch that already shipped says so by number once the board has reloaded, and the message has the focus', async () => {
    boardThatRefuses(dispatchErrors.dispatchAlreadyShipped);

    await tryToCancel();

    const alert = await screen.findByRole('alert');
    await dispatchTable();
    expect(within(alert).getByText(alreadyShipped)).toBeDefined();
    expect(within(alert).getByText('Dispatch DSP-00001')).toBeDefined();
    expect(document.activeElement).toBe(alert.parentElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#1124 TC2 a dispatch cancelled elsewhere leaves the Ready tab, and its message stays with the focus', async () => {
    const memory = sampleApi();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>(async (command) => {
      await memory.cancelDispatch(command);
      return writeRefusal(dispatchErrors.dispatchCancelled);
    });
    renderBoard(memory, { cancelApi: { cancelDispatch } });

    await tryToCancel();

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('This dispatch was already cancelled.')).toBeDefined();
    expect(document.activeElement).toBe(alert.parentElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#1124 TC2 a dispatch read at an old version keeps the words in its dialog', async () => {
    boardThatRefuses({ code: 'WRITE-003', message: 'Your save was not applied.' });

    const dialog = await tryToCancel();

    expect(await within(dialog).findByText('Your save was not applied.')).toBeDefined();
  });

  it('#1124 TC3 closing the message leaves the rows and moves the focus to the page title', async () => {
    boardThatRefuses(dispatchErrors.dispatchAlreadyShipped);
    await tryToCancel();
    const alert = await screen.findByRole('alert');

    await userEvent.click(within(alert).getByRole('button'));

    await vi.waitFor(() => expect(screen.queryByText(alreadyShipped)).toBeNull());
    expect(await dispatchTable()).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('#1124 TC4 a cancel that works takes the older message away', async () => {
    boardThatRefuses(dispatchErrors.dispatchAlreadyShipped);
    await tryToCancel();
    await screen.findByText(alreadyShipped);

    await tryToCancel();

    expect(await screen.findByText('No dispatch is waiting at the gate.')).toBeDefined();
    expect(screen.queryByText(alreadyShipped)).toBeNull();
  });
});

describe('cancel dispatch words', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      {children}
    </UiKitProvider>
  );
  const target = { dispatchId: shippingSampleIds.readyDispatch, version: 1 };

  it('#980 TC2 says in our words that a dispatch already shipped, and hands them to the board', async () => {
    const onCancelled = vi.fn();
    const onMovedOn = vi.fn();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>(() =>
      Promise.resolve(writeRefusal(dispatchErrors.dispatchAlreadyShipped)),
    );
    const { result } = renderHook(
      () => useCancelDispatch({ api: { cancelDispatch }, target, onCancelled, onMovedOn }),
      { wrapper },
    );
    act(() => result.current.setReason('Wrong customer'));

    await act(() => result.current.confirm());

    expect(onMovedOn.mock.calls).toEqual([
      ['This dispatch has already gone through the gate, so it cannot be cancelled.'],
    ]);
    expect(onCancelled).not.toHaveBeenCalled();
  });
});
