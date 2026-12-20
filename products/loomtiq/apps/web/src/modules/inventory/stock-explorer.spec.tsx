import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type { StockLine } from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  StockExplorer,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const firstPageSize = 50;
const sampleLineCount = 60;
const headerRowCount = 1;
const searchPauseMs = 300;

function renderExplorer(
  api: InventoryReadApi,
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
  initialStateKey?: string,
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <StockExplorer api={api} initialStateKey={initialStateKey} />
    </UiKitProvider>,
  );
}

async function stockTable() {
  return screen.findByRole('table', { name: 'Stock' });
}

function bodyRows(table: HTMLElement) {
  return within(table).getAllByRole('row').slice(headerRowCount);
}

function choose(selectName: string, optionLabel: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  fireEvent.click(screen.getByTitle(optionLabel));
}

/** A one-line stock built from the sample's first line, so a test controls the values it checks. */
async function oneLineApi(change: Partial<StockLine>) {
  const sample = new MemoryInventoryReadApi();
  const { rows } = await sample.stock({ pageSize: 1 });
  const { states } = await sample.stockStateLabels();
  const [line] = rows;
  if (!line) {
    throw new Error('The sample has no stock lines.');
  }
  return new MemoryInventoryReadApi({
    labels: states,
    lines: [{ ...line, ...change }],
    ledger: {},
    movements: [],
    putAwayQueue: [],
  });
}

describe('stock explorer', () => {
  it('INV-T09 TC2 pages with a cursor: Load more appends the rest and then disappears', async () => {
    renderExplorer(new MemoryInventoryReadApi());
    const table = await stockTable();
    expect(bodyRows(table)).toHaveLength(firstPageSize);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(sampleLineCount);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('INV-T09 TC3 filters by status, then by state, and says so when nothing matches', async () => {
    renderExplorer(new MemoryInventoryReadApi());
    await stockTable();

    choose('Status', 'Blocked');
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Stock' }))).toHaveLength(15);
    });
    expect(
      within(screen.getByRole('table', { name: 'Stock' })).queryByText('Available'),
    ).toBeNull();

    choose('Status', 'Available');
    choose('State', 'Quality pending');
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Stock' }))).toHaveLength(8);
    });
    const table = screen.getByRole('table', { name: 'Stock' });
    expect(within(table).getAllByText('Quality pending')).toHaveLength(8);

    fireEvent.change(screen.getByLabelText('Search item code or name'), {
      target: { value: 'no such item' },
    });
    expect(await screen.findByText('No stock matches.')).toBeInTheDocument();
  });

  it('INV-T09 TC4 shows a quantity as received and a missing value as a dash', async () => {
    const api = await oneLineApi({
      onHand: { value: '12.500', unit: 'MTR' },
      reserved: null,
      availableToPromise: null,
    });
    renderExplorer(api);
    const table = await stockTable();
    expect(within(table).getByText('12.5 m')).toBeInTheDocument();

    fireEvent.click(within(table).getByRole('button', { name: /^ITEM-/ }));

    const dialog = await screen.findByRole('dialog');
    const reserved = within(dialog).getByText('Reserved').nextElementSibling;
    expect(reserved?.textContent).toBe('—');
  });

  it('INV-T09 TC5 shows the key of a state that has no label', async () => {
    const api = await oneLineApi({ stateKey: 'unlabelled_state' });
    renderExplorer(api);
    const table = await stockTable();
    expect(within(table).getByText('unlabelled_state')).toBeInTheDocument();
  });

  it('INV-T09 TC6 explains a line: attributes with their source, and the ledger newest first', async () => {
    renderExplorer(new MemoryInventoryReadApi());
    const table = await stockTable();
    const row = within(table).getByText('HU-8').closest('tr');
    if (!row) {
      throw new Error('The row of HU-8 is not in the table.');
    }

    fireEvent.click(within(row).getByRole('button', { name: /^ITEM-/ }));

    const dialog = await screen.findByRole('dialog');
    const attributes = await within(dialog).findByRole('table', { name: /Handling unit HU-8/ });
    expect(within(attributes).getAllByText('Measured')).toHaveLength(3);
    const ledger = await within(dialog).findByRole('table', { name: 'Ledger' });
    const movements = bodyRows(ledger).map((movement) => movement.textContent ?? '');
    expect(movements).toHaveLength(3);
    expect(movements[0]).toContain('Reversal');
    expect(movements[2]).toContain('receipt');
  });

  it('INV-T09 TC7 shows the error state when stock cannot be loaded', async () => {
    const api = new MemoryInventoryReadApi();
    vi.spyOn(api, 'stock').mockRejectedValue(new Error('The stock service is down.'));
    renderExplorer(api);
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
  });

  it('INV-T37 TC1 holds the table in a region named Stock, with Load more in the same card', async () => {
    renderExplorer(new MemoryInventoryReadApi());
    const table = await stockTable();

    const region = screen.getByRole('region', { name: 'Stock' });
    expect(region).toContainElement(table);
    const loadMore = screen.getByRole('button', { name: 'Load more' });
    expect(region.parentElement).toContainElement(loadMore);
    expect(region).not.toContainElement(loadMore);
  });

  it.each(['Location', 'Status', 'State'])(
    'INV-T37 TC2 labels the %s filter with visible text and finds it by that name',
    async (name) => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
      expect(screen.getByText(name, { selector: 'label' })).toBeVisible();
    },
  );

  it('INV-T37 TC3 says there is no stock yet when there are no lines and no filter', async () => {
    renderExplorer(
      new MemoryInventoryReadApi({
        labels: [],
        lines: [],
        ledger: {},
        movements: [],
        putAwayQueue: [],
      }),
    );

    expect(await screen.findByText('No stock yet.')).toBeInTheDocument();
    expect(screen.queryByText('No stock matches.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('INV-T37 TC3 says no stock matches when a filter finds none, and Clear filters restores the list', async () => {
    renderExplorer(await oneLineApi({ status: 'available' }));
    await stockTable();

    choose('Status', 'Blocked');
    expect(await screen.findByText('No stock matches.')).toBeInTheDocument();
    expect(screen.queryByText('No stock yet.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(bodyRows(await stockTable())).toHaveLength(1);
  });

  it.each(['light', 'dark'] as const)('INV-T37 TC4 has no axe violations in %s', async (scheme) => {
    const { container } = renderExplorer(new MemoryInventoryReadApi(), scheme);
    await stockTable();

    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  it('INV-T42 TC1 opens with the State filter set and loads only that state', async () => {
    renderExplorer(new MemoryInventoryReadApi(), 'light', 'quality_pending');

    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Stock' }))).toHaveLength(8);
    });
    expect(screen.getByTitle('Quality pending')).toBeInTheDocument();
  });

  it('INV-T42 TC2 ignores a state key that has no label and lists every state', async () => {
    renderExplorer(new MemoryInventoryReadApi(), 'light', 'no_such_state');

    const table = await stockTable();
    expect(bodyRows(table)).toHaveLength(firstPageSize);
    expect(screen.queryByTitle('Quality pending')).not.toBeInTheDocument();
  });

  describe('INV-S1', () => {
    it('INV-S1 TC1 the frame has one h1 Stock explorer, its crumbs and the subtitle', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1, name: 'Stock explorer' })).toBeVisible();
      const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
      expect(within(crumbs).getByText('Inventory')).toBeVisible();
      expect(within(crumbs).getByText('Stock explorer')).toBeVisible();
      expect(
        screen.getByText(
          'Every stock line with one clear state. Select a line to see its history.',
        ),
      ).toBeVisible();
    });

    it.each([
      ['Save view', 'Saved views are not built yet'],
      ['Export', 'Export is not built yet'],
    ])('INV-S1 TC2 the %s button is turned off and names its reason', async (name, reason) => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      const button = screen.getByRole('button', { name });

      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(reason);
      expect(screen.getByText(reason)).toBeVisible();
    });

    it.each([
      ['Store', 'All stores', 'Stores are not set up yet'],
      ['Group by', 'No grouping', 'Grouping is not built yet'],
    ])(
      'INV-S1 TC3 the %s filter is turned off, labelled and names its reason',
      async (name, shown, reason) => {
        renderExplorer(new MemoryInventoryReadApi());
        await stockTable();

        const select = screen.getByRole('combobox', { name });

        expect(select).toBeDisabled();
        expect(select).toHaveAccessibleDescription(reason);
        expect(screen.getByText(name, { selector: 'label' })).toBeVisible();
        expect(screen.getByText(shown)).toBeVisible();
      },
    );

    it('INV-S1 TC4 a failed label read shows its error inside the frame', async () => {
      const api = new MemoryInventoryReadApi();
      vi.spyOn(api, 'stockStateLabels').mockRejectedValue(new Error('The read failed.'));
      renderExplorer(api);

      expect(await screen.findByText('Stock could not be loaded.')).toBeVisible();
      expect(screen.getByRole('heading', { level: 1, name: 'Stock explorer' })).toBeVisible();
    });

    it.each(['light', 'dark'] as const)(
      'INV-S1 TC5 the frame has no axe violations in %s',
      async (scheme) => {
        const { container } = renderExplorer(new MemoryInventoryReadApi(), scheme);
        await stockTable();

        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );
  });

  describe('PERF-T08', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('PERF-T08 TC4 typing a search sends one stock request', async () => {
      vi.useFakeTimers();
      const api = new MemoryInventoryReadApi();
      const stockRequests = vi.spyOn(api, 'stock');
      renderExplorer(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(stockRequests).toHaveBeenCalledTimes(1);

      const search = screen.getByLabelText('Search item code or name');
      for (const typed of ['a', 'ab', 'abc']) {
        fireEvent.change(search, { target: { value: typed } });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(searchPauseMs - 1);
        });
      }
      expect(stockRequests).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(stockRequests).toHaveBeenCalledTimes(2);
      expect(stockRequests).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'abc' }));
    });

    it('PERF-T08 TC4 a changed place filter sends its request at once', async () => {
      vi.useFakeTimers();
      const api = new MemoryInventoryReadApi();
      const stockRequests = vi.spyOn(api, 'stock');
      renderExplorer(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(stockRequests).toHaveBeenCalledTimes(1);

      choose('Location', 'QC-1');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(stockRequests).toHaveBeenCalledTimes(2);
      expect(stockRequests).toHaveBeenLastCalledWith(
        expect.objectContaining({ locationId: expect.any(String) }),
      );
    });
  });
});
