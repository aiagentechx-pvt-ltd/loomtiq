import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchErrors } from '@loomtiq/contracts';
import {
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
  api: Pick<ShippingApi, 'dispatches'>,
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
    renderBoard({ dispatches });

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
    renderBoard({ dispatches });

    expect(await screen.findByRole('button', { name: 'DSP-00001' })).toBeDefined();
    expect(dispatches).toHaveBeenCalledWith('ready');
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

describe('cancel dispatch words', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      {children}
    </UiKitProvider>
  );
  const target = { dispatchId: shippingSampleIds.readyDispatch, version: 1 };

  it('#980 TC2 says in our words that a dispatch already shipped, and reloads the board', async () => {
    const onCancelled = vi.fn();
    const cancelDispatch = vi.fn<ShippingApi['cancelDispatch']>(() =>
      Promise.resolve(writeRefusal(dispatchErrors.dispatchAlreadyShipped)),
    );
    const { result } = renderHook(
      () => useCancelDispatch({ api: { cancelDispatch }, target, onCancelled }),
      { wrapper },
    );
    act(() => result.current.setReason('Wrong customer'));

    await act(() => result.current.confirm());

    expect(result.current.failure).toBe(
      'This dispatch has already gone through the gate, so it cannot be cancelled.',
    );
    expect(onCancelled).toHaveBeenCalledTimes(1);
  });
});
