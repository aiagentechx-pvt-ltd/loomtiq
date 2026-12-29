import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type { StockLine, StockPage, StockQuery } from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  StockExplorer,
  type InventoryReadApi,
  type SavedStockView,
  type SavedStockViewsSetup,
  type StockLabelPrintAction,
  type StockLabelPrintJob,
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

function renderExplorerWithPrint(api: InventoryReadApi, printAction: StockLabelPrintAction) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <StockExplorer api={api} printAction={printAction} />
    </UiKitProvider>,
  );
}

async function stockTable() {
  return screen.findByRole('table', { name: 'Stock' });
}

// Rows are read by tag: a role query over every row of a fifty-row table is slow on a loaded machine.
function bodyRows(table: HTMLElement) {
  return [...table.querySelectorAll('tr')].slice(headerRowCount);
}

function firstItemButton(table: HTMLElement) {
  const [button] = within(table).getAllByRole('button', { name: /^ITEM-/ });
  if (!button) {
    throw new Error('The table has no item button.');
  }
  return button;
}

/** Chooses the line held in the handling unit and returns its row. */
function openHandlingUnitLine(table: HTMLElement, unitCode: string) {
  const row = within(table).getByText(unitCode).closest('tr');
  if (!row) {
    throw new Error(`The row of ${unitCode} is not in the table.`);
  }
  fireEvent.click(within(row).getByRole('button', { name: /^ITEM-/ }));
  return row;
}

function firstBodyRow(table: HTMLElement) {
  const [row] = bodyRows(table);
  if (!row) {
    throw new Error('The table has no body row.');
  }
  return row;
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

    fireEvent.change(screen.getByLabelText('Search item, handling unit or lot'), {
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

    const card = await screen.findByRole('region', { name: 'HU-0' });
    const reserved = within(card).getByText('Reserved').nextElementSibling;
    expect(reserved?.textContent).toBe('—');
  });

  it('INV-T09 TC5 shows the key of a state that has no label', async () => {
    const api = await oneLineApi({ stateKey: 'unlabelled_state' });
    renderExplorer(api);
    const table = await stockTable();
    expect(within(table).getByText('unlabelled_state')).toBeInTheDocument();
  });

  it('INV-T09 TC6 explains a line: attributes with their source, and the history newest first', async () => {
    renderExplorer(new MemoryInventoryReadApi());
    const table = await stockTable();
    openHandlingUnitLine(table, 'HU-8');

    const card = await screen.findByRole('region', { name: 'HU-8' });
    const attributes = await within(card).findByRole('table', { name: /Handling unit HU-8/ });
    expect(within(attributes).getAllByText('Measured')).toHaveLength(3);
    const history = await within(card).findByRole('region', { name: 'History' });
    const movements = within(history)
      .getAllByRole('listitem')
      .map((movement) => movement.textContent ?? '');
    expect(movements).toHaveLength(3);
    expect(movements[0]).toContain('Reversal');
    expect(movements[2]).toContain('Received');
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

    it('INV-S1 TC2 the Save view button is turned off and names its reason', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      const button = screen.getByRole('button', { name: 'Save view' });

      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription('Saved views are not built yet');
      expect(screen.getByText('Saved views are not built yet')).toBeVisible();
    });

    it('#1835 the Export button is on and Save view stays off', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Save view' })).toBeDisabled();
    });

    it('#1835 TC2 stops above 10,000 lines', async () => {
      const sample = new MemoryInventoryReadApi();
      const [line] = (await sample.stock({ pageSize: 1 })).rows;
      if (line === undefined) {
        throw new Error('The sample holds no stock.');
      }
      const downloads: string[] = [];
      const createObjectUrl = URL.createObjectURL;
      URL.createObjectURL = () => {
        downloads.push('stock.csv');
        return 'blob:stock';
      };
      const overLimitLines = 10_001;
      const exportPageSize = 500;
      class OverLimitStockApi extends MemoryInventoryReadApi {
        override stock(query: StockQuery): Promise<StockPage> {
          const start = query.pageToken === undefined ? 0 : Number(query.pageToken);
          const size = Math.min(exportPageSize, overLimitLines - start);
          const rows = Array.from({ length: size }, () => line);
          const next = start + rows.length;
          return Promise.resolve({
            rows,
            nextPageToken: next < overLimitLines ? String(next) : null,
          });
        }
      }
      try {
        renderExplorer(new OverLimitStockApi());
        await stockTable();
        fireEvent.click(screen.getByRole('button', { name: 'Export' }));

        expect(await screen.findByText('Export stops at 10,000 lines.')).toBeVisible();
        expect(downloads).toEqual([]);
      } finally {
        URL.createObjectURL = createObjectUrl;
      }
    });

    it.each([['Store', 'All stores', 'Stores are not set up yet']])(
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

  describe('INV-S2', () => {
    it('INV-S2 TC1 the lot and the handling unit each sit in their own element in Lot / unit', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      const table = await stockTable();
      const columns = within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent);
      expect(columns).toEqual([
        'Item',
        'Lot / unit',
        'Variant',
        'On hand',
        'Location',
        'State',
        'Reserved',
        'Last movement',
      ]);

      const unit = within(table).getByText('HU-8');

      expect(unit.tagName).toBe('SPAN');
    });

    it('INV-S2 TC1 a line with both shows the lot, a dot and the handling unit in two elements', async () => {
      const { rows } = await new MemoryInventoryReadApi().stock({ pageSize: sampleLineCount });
      const both = rows.find((row) => row.lot !== null && row.handlingUnit !== null);
      if (!both) {
        throw new Error('The sample has no line with a lot and a handling unit.');
      }
      renderExplorer(await oneLineApi({ lot: both.lot, handlingUnit: both.handlingUnit }));
      const row = firstBodyRow(await stockTable());

      const cell = within(row).getAllByRole('cell')[1];

      expect(cell?.querySelectorAll('span')).toHaveLength(2);
      expect(cell?.textContent).toBe(`${both.lot?.code} · ${both.handlingUnit?.code}`);
    });

    it('INV-S2 TC1 shows a dash for a line with no lot and no handling unit, and the caption says "1 line shown"', async () => {
      renderExplorer(await oneLineApi({ lot: null, handlingUnit: null }));
      const row = firstBodyRow(await stockTable());
      expect(within(row).getAllByRole('cell')[1]?.textContent).toBe('—');
      expect(await screen.findByText('1 line shown')).toBeInTheDocument();
    });

    it('INV-S2 TC2 shows what is reserved with its unit, and a dash when nothing is known', async () => {
      const held = await oneLineApi({ reserved: { value: '14.000', unit: 'PCS' } });
      const { unmount } = renderExplorer(held);
      const heldRow = firstBodyRow(await stockTable());
      expect(within(heldRow).getAllByRole('cell')[6]?.textContent).toBe('14 PCS');
      unmount();

      renderExplorer(await oneLineApi({ reserved: null }));
      const unknownRow = firstBodyRow(await stockTable());
      const cells = within(unknownRow).getAllByRole('cell');
      expect(cells[6]?.textContent).toBe('—');
    });

    it('INV-S2 TC3 counts the lines shown: 50 with more to load, then 60', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();
      expect(screen.getByText('50 lines shown, more to load')).toBeVisible();

      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

      expect(await screen.findByText('60 lines shown')).toBeVisible();
      expect(screen.queryByText(/more to load/)).not.toBeInTheDocument();
    });

    it('INV-S2 TC4 the item code stays the button that opens the line', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      const table = await stockTable();
      const firstRow = firstBodyRow(table);

      const code = within(firstRow).getByRole('button', { name: /^ITEM-/ });
      fireEvent.click(code);

      await waitFor(() => {
        expect(firstRow).toHaveAttribute('aria-selected', 'true');
      });
      expect(await screen.findByRole('region', { name: 'HU-0' })).toBeInTheDocument();
    });

    it('INV-S2 TC5 the card with every line and the caption has no axe violations', async () => {
      renderExplorer(new MemoryInventoryReadApi(), 'dark');
      await stockTable();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      const caption = await screen.findByText('60 lines shown');

      const card = caption.closest('.lq-list-card');
      if (!(card instanceof HTMLElement)) {
        throw new Error('The caption is not inside the stock card.');
      }
      const results = await axe.run(card, { resultTypes: ['violations'] });

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    });
  });

  describe('INV-S3', () => {
    /** Two lines with plain item codes, so each card has a title of its own. */
    async function twoLineApi() {
      const sample = new MemoryInventoryReadApi();
      const { rows } = await sample.stock({ pageSize: 2 });
      const { states } = await sample.stockStateLabels();
      const [first, second] = rows;
      if (!first || !second) {
        throw new Error('The sample has fewer than two stock lines.');
      }
      const plain = (line: StockLine, code: string): StockLine => ({
        ...line,
        lot: null,
        handlingUnit: null,
        item: { ...line.item, code },
      });
      const lines = [plain(first, 'ITEM-A'), plain(second, 'ITEM-B')];
      const api = new MemoryInventoryReadApi({
        labels: states,
        lines,
        ledger: {},
        movements: [],
        putAwayQueue: [],
      });
      return { api, lines };
    }

    it('INV-S3 TC1 reads no stock line and no ledger before a line is chosen, and shows a hint', async () => {
      const api = new MemoryInventoryReadApi();
      const lineRead = vi.spyOn(api, 'stockLine');
      const ledgerRead = vi.spyOn(api, 'ledger');
      renderExplorer(api);
      await stockTable();

      expect(screen.getByText('Choose a stock line to see its details and history.')).toBeVisible();
      expect(lineRead).not.toHaveBeenCalled();
      expect(ledgerRead).not.toHaveBeenCalled();
    });

    it('INV-S3 TC2 the card is titled by the handling unit, carries the state chip, and the row is selected', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      const table = await stockTable();
      const row = openHandlingUnitLine(table, 'HU-8');

      const card = await screen.findByRole('region', { name: 'HU-8' });
      expect(within(card).getByRole('heading', { level: 2, name: 'HU-8' })).toBeVisible();
      const stateWord = within(row).getAllByRole('cell')[5]?.textContent ?? '';
      expect(within(card).getByText(stateWord)).toBeVisible();
      expect(row).toHaveAttribute('aria-selected', 'true');
      const selectedRows = within(table)
        .getAllByRole('row')
        .filter((candidate) => candidate.hasAttribute('aria-selected'));
      expect(selectedRows).toEqual([row]);
    });

    it('INV-S3 TC5 two quick choices show the second line even when the first reply comes late', async () => {
      const { api } = await twoLineApi();
      const readLine = api.stockLine.bind(api);
      let releaseFirst: () => void = () => undefined;
      const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      vi.spyOn(api, 'stockLine').mockImplementation(async (stockKeyId) => {
        const line = await readLine(stockKeyId);
        if (line?.item.code === 'ITEM-A') {
          await firstGate;
        }
        return line;
      });
      renderExplorer(api);
      const table = await stockTable();

      fireEvent.click(within(table).getByRole('button', { name: 'ITEM-A' }));
      fireEvent.click(within(table).getByRole('button', { name: 'ITEM-B' }));
      expect(await screen.findByRole('region', { name: 'ITEM-B' })).toBeVisible();
      await act(async () => {
        releaseFirst();
        await firstGate;
      });

      expect(screen.getByRole('region', { name: 'ITEM-B' })).toBeVisible();
      expect(screen.queryByRole('region', { name: 'ITEM-A' })).not.toBeInTheDocument();
    });

    it('INV-S3 TC6 a failed line read says so in the card and leaves the table', async () => {
      const api = new MemoryInventoryReadApi();
      vi.spyOn(api, 'stockLine').mockRejectedValue(new Error('The read failed.'));
      renderExplorer(api);
      const table = await stockTable();

      fireEvent.click(firstItemButton(table));

      expect(await screen.findByText('The stock line could not be loaded.')).toBeVisible();
      expect(screen.getByRole('table', { name: 'Stock' })).toBeVisible();
    });

    it('INV-S3 TC6 Retry reads the line again after a failed read', async () => {
      const api = new MemoryInventoryReadApi();
      const read = vi.spyOn(api, 'stockLine').mockRejectedValueOnce(new Error('The read failed.'));
      renderExplorer(api);
      fireEvent.click(firstItemButton(await stockTable()));
      await screen.findByText('The stock line could not be loaded.');

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByRole('region', { name: 'HU-0' })).toBeInTheDocument();
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('INV-S3 TC3 the card shows Reserved and Available to promise as dashes when they are not known', async () => {
      const api = await oneLineApi({ reserved: null, availableToPromise: null });
      renderExplorer(api);
      fireEvent.click(firstItemButton(await stockTable()));

      const card = await screen.findByRole('region', { name: 'HU-0' });
      expect(within(card).getByText('Reserved').nextElementSibling?.textContent).toBe('—');
      expect(within(card).getByText('Available to promise').nextElementSibling?.textContent).toBe(
        '—',
      );
    });

    it('INV-S3 TC4 the card shows the measured values and the history of the line', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      openHandlingUnitLine(await stockTable(), 'HU-8');

      const card = await screen.findByRole('region', { name: 'HU-8' });
      expect(await within(card).findByRole('table', { name: /Handling unit HU-8/ })).toBeVisible();
      expect(await within(card).findByRole('region', { name: 'History' })).toBeVisible();
    });

    it('INV-S4 TC1 the History lists the three movements of a line newest first', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      openHandlingUnitLine(await stockTable(), 'HU-8');

      const history = await screen.findByRole('region', { name: 'History' });
      const movements = await within(history).findAllByRole('listitem');
      expect(movements).toHaveLength(3);
      expect(movements[0]?.textContent).toContain(' · Reversal');
      expect(movements[2]?.textContent).toContain('Received');
      expect(movements[2]?.textContent).toContain(' → ');
    });

    it('INV-S4 TC2 a failed ledger read says so in the History and Try again reads it again', async () => {
      const api = new MemoryInventoryReadApi();
      const read = vi.spyOn(api, 'ledger').mockRejectedValueOnce(new Error('The read failed.'));
      renderExplorer(api);
      fireEvent.click(firstItemButton(await stockTable()));

      const history = await screen.findByRole('region', { name: 'History' });
      expect(await within(history).findByText('The history could not be loaded.')).toBeVisible();
      fireEvent.click(within(history).getByRole('button', { name: 'Try again' }));

      expect(await within(history).findByRole('list')).toBeVisible();
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('#1957 TC1 names each movement in words', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      openHandlingUnitLine(await stockTable(), 'HU-8');

      const history = await screen.findByRole('region', { name: 'History' });
      const movements = await within(history).findAllByRole('listitem');

      for (const movement of movements) {
        expect(movement.textContent).toMatch(/^[A-Z][a-z ]+ · /);
      }
    });

    it('INV-S4 TC3 the card shows four turned-off actions, each with its reason', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      fireEvent.click(firstItemButton(await stockTable()));

      const card = await screen.findByRole('region', { name: 'HU-0' });
      const reasons = {
        Move: 'Move is off: it needs access to transfer stock',
        'Put on hold': 'Put on hold is off: it needs access to change the status of stock',
        Adjust: 'Adjust is off: it waits for approvals',
        'Reprint label': 'Stock labels are not built yet',
      };
      for (const [name, reason] of Object.entries(reasons)) {
        const action = within(card).getByRole('button', { name });
        expect(action).toBeDisabled();
        expect(action).toHaveAccessibleDescription(reason);
      }
    });

    it('#923 TC1 without a print action the card shows no print button and keeps the turned-off Reprint', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      fireEvent.click(firstItemButton(await stockTable()));

      const card = await screen.findByRole('region', { name: 'HU-0' });
      expect(within(card).queryByRole('button', { name: /^Print/ })).toBeNull();
      expect(within(card).getByRole('button', { name: 'Reprint label' })).toBeDisabled();
    });

    it('#923 TC2 gives the print action the unit id with unit_face and the place id with bin', async () => {
      const api = new MemoryInventoryReadApi();
      const { rows } = await api.stock({ pageSize: 1 });
      const [line] = rows;
      if (!line?.handlingUnit) {
        throw new Error('The first sample line has no handling unit.');
      }
      const printAction = vi.fn((job: StockLabelPrintJob) => (
        <button type="button">{`Print ${job.kind}`}</button>
      ));
      renderExplorerWithPrint(api, printAction);
      fireEvent.click(firstItemButton(await stockTable()));

      const card = await screen.findByRole('region', { name: line.handlingUnit.code });
      expect(within(card).getByRole('button', { name: 'Print unit_face' })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Print bin' })).toBeInTheDocument();
      expect(within(card).queryByRole('button', { name: 'Reprint label' })).toBeNull();
      expect(printAction).toHaveBeenCalledWith({
        subjectIds: [line.handlingUnit.id],
        kind: 'unit_face',
      });
      expect(printAction).toHaveBeenCalledWith({ subjectIds: [line.location.id], kind: 'bin' });
    });

    it('INV-S4 TC4 the footnote names what is available to promise, and a hint comes before a choice', async () => {
      renderExplorer(await oneLineApi({ availableToPromise: { value: '12.500', unit: 'MTR' } }));
      const table = await stockTable();
      expect(
        screen.getByText('Choose a stock line to see what is available to promise.'),
      ).toBeVisible();

      fireEvent.click(firstItemButton(table));

      expect(await screen.findByText(/^Available to promise for HU-0: 12\.5 m$/)).toBeVisible();
    });

    it('INV-S4 TC4 the footnote shows a dash when available to promise is not known', async () => {
      renderExplorer(await oneLineApi({ availableToPromise: null }));
      fireEvent.click(firstItemButton(await stockTable()));

      expect(await screen.findByText(/^Available to promise for HU-0: —$/)).toBeVisible();
    });

    it('INV-S4 TC5 Allocate opens the allocation board', async () => {
      const open = vi.fn();
      render(
        <UiKitProvider timeZone="UTC">
          <StockExplorer api={new MemoryInventoryReadApi()} onOpenAllocation={open} />
        </UiKitProvider>,
      );
      await stockTable();

      fireEvent.click(screen.getByRole('button', { name: 'Allocate' }));

      expect(open).toHaveBeenCalledTimes(1);
    });

    it.each(['light', 'dark'] as const)(
      'INV-S4 TC6 the card with its history list and Allocate has no axe violations in %s',
      async (scheme) => {
        const { container } = render(
          <UiKitProvider timeZone="UTC" colorScheme={scheme}>
            <StockExplorer api={new MemoryInventoryReadApi()} onOpenAllocation={vi.fn()} />
          </UiKitProvider>,
        );
        fireEvent.click(firstItemButton(await stockTable()));
        const history = await screen.findByRole('region', { name: 'History' });
        await within(history).findByRole('list');

        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );

    it('INV-S4 TC5 there is no Allocate button without the callback', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      expect(screen.queryByRole('button', { name: 'Allocate' })).not.toBeInTheDocument();
    });

    it.each(['light', 'dark'] as const)(
      'INV-S3 TC7 the page with a line chosen has no axe violations in %s',
      async (scheme) => {
        const { container } = renderExplorer(new MemoryInventoryReadApi(), scheme);
        const table = await stockTable();
        fireEvent.click(firstItemButton(table));
        await screen.findByRole('region', { name: 'History' });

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

      const search = screen.getByLabelText('Search item, handling unit or lot');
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

    it('#1834 TC1 opens a group into its lines', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();
      choose('Group by', 'Item and lot');

      const group = await screen.findByRole('button', { name: 'Open ITEM-100 · LOT-0' });
      fireEvent.click(group);

      expect(await screen.findByRole('button', { name: 'ITEM-100' })).toBeVisible();
      expect(screen.getByText('LOT-0')).toBeVisible();
    });

    it('#1834 TC2 stays the same without a grouping', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      const table = await stockTable();

      expect(within(table).getAllByRole('button', { name: /^ITEM-/ }).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Open ITEM-100 · LOT-0' })).toBeNull();
      expect(screen.getByRole('combobox', { name: 'Group by' })).toBeEnabled();
    });

    it('#1834 TC3 says why an order cannot group', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      const choice = screen.getByRole('button', { name: 'Customer order' });
      expect(choice).toBeDisabled();
      expect(choice).toHaveAccessibleDescription('Stock cannot be grouped by customer order yet');
      expect(screen.getByText('Stock cannot be grouped by customer order yet')).toBeVisible();
    });
  });

  describe('#1838', () => {
    async function saveViewNamed(name: string) {
      fireEvent.click(screen.getByRole('button', { name: 'Save view' }));
      const saveDialog = await screen.findByRole('dialog', { name: 'Save view' });
      fireEvent.change(within(saveDialog).getByRole('textbox', { name: 'Name' }), {
        target: { value: name },
      });
      fireEvent.click(within(saveDialog).getByRole('button', { name: 'Save view' }));
    }

    it('#1838 TC1 restores a view', async () => {
      renderExplorerWithViews(async () => undefined);
      await stockTable();

      expect(screen.getByRole('button', { name: 'Save view' })).toBeEnabled();
      fireEvent.change(screen.getByLabelText('Search item, handling unit or lot'), {
        target: { value: 'ITEM-100' },
      });
      choose('Group by', 'Item and lot');
      await saveViewNamed('Crew rolls');
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Save view' })).toBeNull();
      });
      await screen.findByRole('combobox', { name: 'Saved views' });

      fireEvent.change(screen.getByLabelText('Search item, handling unit or lot'), {
        target: { value: '' },
      });
      choose('Group by', 'No grouping');
      choose('Saved views', 'Crew rolls');

      expect(await screen.findByLabelText('Search item, handling unit or lot')).toHaveValue(
        'ITEM-100',
      );
      expect(await screen.findByRole('button', { name: 'Open ITEM-100 · LOT-0' })).toBeVisible();
    });

    it('#1838 TC2 keeps the filters when saving fails', async () => {
      renderExplorerWithViews(() => Promise.reject(new Error('The view was not stored.')));
      await stockTable();

      fireEvent.change(screen.getByLabelText('Search item, handling unit or lot'), {
        target: { value: 'ITEM-100' },
      });
      choose('Group by', 'Item and lot');
      await saveViewNamed('Crew rolls');

      expect(
        await screen.findByText('The view could not be saved. The filters are unchanged.'),
      ).toBeVisible();
      expect(screen.getByLabelText('Search item, handling unit or lot')).toHaveValue('ITEM-100');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Open ITEM-100 · LOT-0' })).toBeVisible(),
      );
    });

    it('#1838 TC3 works without views', async () => {
      renderExplorer(new MemoryInventoryReadApi());
      await stockTable();

      expect(screen.queryByRole('combobox', { name: 'Saved views' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Save view' })).toBeDisabled();
    });
  });

  describe('an open group', () => {
    const [seedLine] = inventorySample.lines;
    if (!seedLine) throw new Error('The sample has no stock lines.');
    const lotLine = inventorySample.lines.find((line) => line.lot !== null);
    if (!lotLine?.lot) throw new Error('The sample has no lot.');
    const { lot } = lotLine;

    /** Lines of one item: the first `lotLineCount` are of one lot, the others of none. */
    function linesOfOneItem(lotLineCount: number, looseLineCount: number): StockLine[] {
      return Array.from({ length: lotLineCount + looseLineCount }, (_, index) => ({
        ...seedLine,
        stockKeyId: `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
        stateKey: 'available',
        handlingUnit: null,
        lot: index < lotLineCount ? lot : null,
      }));
    }

    function apiWith(lines: StockLine[]) {
      return new MemoryInventoryReadApi({ ...inventorySample, lines });
    }

    /** Groups the stock by item and lot and gives the button that opens the group. */
    async function groupButton(api: MemoryInventoryReadApi, name: string) {
      renderExplorer(api);
      await stockTable();
      choose('Group by', 'Item and lot');
      return screen.findByRole('button', { name: `Open ${name}` });
    }

    /** Opens the group; gives the reads of stock made from then on. */
    async function openGroup(api: MemoryInventoryReadApi, name: string) {
      const opener = await groupButton(api, name);
      const stock = vi.spyOn(api, 'stock');
      fireEvent.click(opener);
      return stock;
    }

    const lineButtons = () => screen.queryAllByRole('button', { name: seedLine.item.code });

    it('#1834 TC4 reads its lines with the filters of the page', async () => {
      const api = new MemoryInventoryReadApi();
      renderExplorer(api);
      await stockTable();
      choose('Status', 'Available');
      choose('Group by', 'Item and lot');
      const opener = await screen.findByRole('button', { name: 'Open ITEM-100 · LOT-0' });
      const stock = vi.spyOn(api, 'stock');
      fireEvent.click(opener);

      await waitFor(() => {
        expect(stock).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'available',
            itemId: expect.any(String),
            lotId: expect.any(String),
          }),
        );
      });
    });

    it('#1834 TC5 without a lot shows only lines without one, over every page', async () => {
      await openGroup(apiWith(linesOfOneItem(45, 10)), seedLine.item.code);

      await waitFor(() => expect(lineButtons()).toHaveLength(5));
      fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

      await waitFor(() => expect(lineButtons()).toHaveLength(10));
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    });

    it('#1834 TC6 keeps the groups when its lines cannot be read, and reads them again', async () => {
      const api = apiWith(linesOfOneItem(1, 2));
      const opener = await groupButton(api, seedLine.item.code);
      vi.spyOn(api, 'stock').mockRejectedValueOnce(new Error('The read failed.'));
      fireEvent.click(opener);

      const retry = await screen.findByRole('button', { name: 'Try again' });
      expect(opener).toBeInTheDocument();
      fireEvent.click(retry);
      await waitFor(() => expect(lineButtons()).toHaveLength(2));
    });

    it('#1834 TC7 keeps the lines on screen when Load more fails', async () => {
      const stock = await openGroup(apiWith(linesOfOneItem(45, 10)), seedLine.item.code);
      await waitFor(() => expect(lineButtons()).toHaveLength(5));
      stock.mockRejectedValueOnce(new Error('The read failed.'));
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

      await screen.findByRole('alert');
      expect(lineButtons()).toHaveLength(5);
    });

    it('#1834 TC8 drops the lines of a group that is no longer open', async () => {
      const api = apiWith(linesOfOneItem(3, 2));
      const opener = await groupButton(api, `${seedLine.item.code} · ${lot.code}`);
      let answerLate: ((page: StockPage) => void) | undefined;
      vi.spyOn(api, 'stock').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerLate = resolve;
          }),
      );
      fireEvent.click(opener);
      fireEvent.click(screen.getByRole('button', { name: `Open ${seedLine.item.code}` }));
      await waitFor(() => expect(lineButtons()).toHaveLength(2));

      await act(async () => {
        answerLate?.({ rows: linesOfOneItem(3, 0), nextPageToken: null });
        await Promise.resolve();
      });
      expect(lineButtons()).toHaveLength(2);
    });

    it('#1834 TC9 closes when its button is pressed again', async () => {
      await openGroup(apiWith(linesOfOneItem(1, 2)), seedLine.item.code);
      await waitFor(() => expect(lineButtons()).toHaveLength(2));

      const opener = screen.getByRole('button', { name: `Open ${seedLine.item.code}` });
      expect(opener).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(opener);

      expect(lineButtons()).toHaveLength(0);
      expect(opener).toHaveAttribute('aria-expanded', 'false');
    });
  });
});

function renderExplorerWithViews(save: SavedStockViewsSetup['save']) {
  function Host() {
    const [api] = useState(() => new MemoryInventoryReadApi());
    const [views, setViews] = useState<SavedStockView[]>([]);
    return (
      <StockExplorer
        api={api}
        savedViews={{
          views,
          save: async (view) => {
            await save(view);
            setViews((current) => [...current, view]);
          },
        }}
      />
    );
  }
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <Host />
    </UiKitProvider>,
  );
}
