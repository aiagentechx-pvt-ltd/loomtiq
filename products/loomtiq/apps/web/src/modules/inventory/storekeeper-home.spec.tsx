import { fireEvent, render, screen, within } from '@testing-library/react';
import type { StockLine, StockStateLabel } from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  StorekeeperHome,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

function renderHome(
  api: InventoryReadApi,
  onOpenState: (stateKey: string) => void = () => undefined,
) {
  return render(
    <UiKitProvider timeZone="UTC">
      <StorekeeperHome api={api} onOpenState={onOpenState} />
    </UiKitProvider>,
  );
}

/** A stock built from the sample's first line, so a test controls the quantities and states it checks. */
async function stockOf(
  lines: ReadonlyArray<Pick<StockLine, 'stateKey' | 'onHand'>>,
  states?: readonly StockStateLabel[],
) {
  const sample = new MemoryInventoryReadApi();
  const { rows } = await sample.stock({ pageSize: 1 });
  const labels = states ?? (await sample.stockStateLabels()).states;
  const [template] = rows;
  if (!template) {
    throw new Error('The sample has no stock lines.');
  }
  return new MemoryInventoryReadApi({
    labels,
    lines: lines.map((line, index) => ({
      ...template,
      ...line,
      stockKeyId: `0199b2a0-7c31-7abc-8def-77${String(index).padStart(10, '0')}`,
    })),
    ledger: {},
    movements: [],
    putAwayQueue: [],
  });
}

function tileNames() {
  return screen.getAllByRole('button').map((tile) => tile.textContent ?? '');
}

describe('storekeeper home', () => {
  it('INV-T10 TC3 adds quantities exactly per state and shows a second unit in the detail', async () => {
    const api = await stockOf([
      { stateKey: 'available', onHand: { value: '1.25', unit: 'MTR' } },
      { stateKey: 'available', onHand: { value: '2.50', unit: 'MTR' } },
      { stateKey: 'available', onHand: { value: '1200', unit: 'PCS' } },
    ]);
    renderHome(api);

    const tile = await screen.findByRole('button', { name: /Available/ });

    expect(within(tile).getByText('3.75 m')).toBeInTheDocument();
    expect(within(tile).getByText('1,200 PCS')).toBeInTheDocument();
  });

  it('INV-T10 TC4 lists tiles in the labels order, leaves out an empty state and shows an unlabelled key', async () => {
    const api = await stockOf(
      [
        { stateKey: 'second', onHand: { value: '2', unit: 'PCS' } },
        { stateKey: 'unlabelled_state', onHand: { value: '3', unit: 'PCS' } },
        { stateKey: 'first', onHand: { value: '1', unit: 'PCS' } },
      ],
      [
        { key: 'second', label: 'Second', tone: 'amber', order: 1 },
        { key: 'empty', label: 'Empty', tone: 'rose', order: 2 },
        { key: 'first', label: 'First', tone: 'teal', order: 0 },
      ],
    );
    renderHome(api);

    await screen.findByRole('button', { name: /First/ });

    expect(tileNames()).toEqual(['First1 PCS', 'Second2 PCS', 'unlabelled_state3 PCS']);
  });

  it('INV-T10 TC5 opens the state of the chosen tile', async () => {
    const onOpenState = vi.fn();
    renderHome(new MemoryInventoryReadApi(), onOpenState);

    fireEvent.click(await screen.findByRole('button', { name: /Quality pending/ }));

    expect(onOpenState).toHaveBeenCalledExactlyOnceWith('quality_pending');
  });

  it('INV-T10 TC6 shows the error state when the summary cannot be read', async () => {
    const api = new MemoryInventoryReadApi();
    api.stockSummary = () => Promise.reject(new Error('The summary service is down.'));
    renderHome(api);

    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Available/ })).toBeNull();
  });

  it('says so when there is no stock', async () => {
    renderHome(await stockOf([]));

    expect(await screen.findByText('No stock on hand.')).toBeInTheDocument();
  });
});
