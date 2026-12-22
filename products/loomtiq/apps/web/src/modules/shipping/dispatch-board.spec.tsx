import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DispatchBoard, MemoryShippingApi, type ShippingApi } from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderBoard(api: Pick<ShippingApi, 'dispatches'>, onNew = vi.fn(), onOpen = vi.fn()) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchBoard api={api} onNew={onNew} onOpen={onOpen} />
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
