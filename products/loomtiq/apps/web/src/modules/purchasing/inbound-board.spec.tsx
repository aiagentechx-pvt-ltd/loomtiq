import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import {
  InboundBoard,
  MemoryPurchasingReadApi,
  type PurchasingReadApi,
} from '@loomtiq/purchasing/ui';
import { StatusChip } from '@loomtiq/ui/form';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const firstPageSize = 50;
const fullPage = 100;

/** Active tab row count from the memory API with the Active tab's stages. */
async function sampleRowCount() {
  const page = await new MemoryPurchasingReadApi().inboundBoard({
    pageSize: fullPage,
    stages: ['expected', 'unloading', 'in_review', 'part_received'],
  });
  return page.rows.length;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderBoard(
  api: PurchasingReadApi,
  onOpenRow = vi.fn(),
  options: {
    colorScheme?: UiKitProviderProps['colorScheme'];
    timeZone?: string;
  } = {},
) {
  const view = render(
    <UiKitProvider
      timeZone={options.timeZone ?? 'UTC'}
      colorScheme={options.colorScheme ?? 'light'}
    >
      <InboundBoard api={api} onOpenRow={onOpenRow} />
    </UiKitProvider>,
  );
  return { ...view, onOpenRow };
}

function summaryTilesRoot(): HTMLElement {
  const label = screen.getByText('Expected today');
  const grid = label.parentElement?.parentElement;
  if (!grid) {
    throw new Error('The summary tiles were not found.');
  }
  return grid;
}

async function inboundTable() {
  return screen.findByRole('table', { name: 'Inbound' });
}

function bodyRows(table: HTMLElement): HTMLTableRowElement[] {
  return [...table.querySelectorAll('tbody tr')].filter(
    (row) => row instanceof HTMLTableRowElement,
  );
}

async function choose(selectName: string, optionLabel: string) {
  await userEvent.click(screen.getByRole('combobox', { name: selectName }));
  await userEvent.click(await screen.findByTitle(optionLabel));
}

async function sampleRows() {
  const page = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: fullPage });
  return page.rows;
}

/** An API that answers with exactly these rows. */
function apiOf(rows: readonly InboundBoardRow[]) {
  return new MemoryPurchasingReadApi(rows);
}

/** The board's column headers in the mockup's order, as far as the row allows. */
const boardColumnHeaders = [
  'Expected receipt',
  'Supplier',
  'Purchase order',
  'Category',
  'Packages',
  'ETA / arrived',
  'Stage',
  'Inspection',
  'Connected system',
  'Row actions',
];

function columnHeadersOf(table: HTMLElement): (string | null)[] {
  return within(table)
    .getAllByRole('columnheader')
    .map((header) => header.textContent);
}

describe('inbound board', () => {
  it('#792 the inbound table opts into single-line cells so it scrolls sideways on a narrow screen', async () => {
    renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();
    const region = table.closest('.lq-plan-table-scroll');
    expect(region?.classList.contains('lq-plan-table-scroll-single-line')).toBe(true);
  });

  it('PUR-T01 TC2 pages with a cursor: Load more appends the rest and then disappears', async () => {
    const activeCount = await sampleRowCount();
    renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();
    expect(bodyRows(table)).toHaveLength(firstPageSize);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(activeCount);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('PUR-T01 TC3 filters by stage, then by supplier, and says so when no date range matches', async () => {
    const rows = await sampleRows();
    const unloading = rows.filter((row) => row.stage === 'unloading');
    const unloadingFromSecond = unloading.filter((row) => row.supplier.code === 'SUP-002');
    renderBoard(new MemoryPurchasingReadApi());
    await inboundTable();

    await choose('Stage', 'Unloading');
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Inbound' }))).toHaveLength(
        unloading.length,
      );
    });

    await choose('Supplier', 'SUP-002 Second Supplier');
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Inbound' }))).toHaveLength(
        unloadingFromSecond.length,
      );
    });

    // Every sample row arrives in December 2026; "today" is fixed to a day before that.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T09:00:00Z') });
    await userEvent.click(screen.getByLabelText(/Arrival to/));
    const today = await screen.findByTitle('2026-11-15');
    fireEvent.click(today);
    expect(await screen.findByText('No inbound documents match.')).toBeInTheDocument();
  });

  it('PUR-T01 TC4 shows no vehicle line when there is none, and a missing expected receipt as its goods receipt number', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const row: InboundBoardRow = {
      ...sample,
      expectedReceiptNumber: null,
      goodsReceiptId: sample.goodsReceiptId ?? sample.expectedReceiptId,
      goodsReceiptNumber: 'GRN-0042',
      vehicleRef: null,
      arrivedAt: null,
      confirmedAt: null,
      expectedArrivalDate: '2026-12-09',
      isLate: false,
    };
    renderBoard(apiOf([row]));
    const table = await inboundTable();
    const [bodyRow] = bodyRows(table);
    if (!bodyRow) {
      throw new Error('The table has no row.');
    }

    expect(within(bodyRow).getByRole('button', { name: 'GRN-0042' })).toBeInTheDocument();
    const arrivalCell = bodyRow.querySelectorAll('td')[5];
    expect(arrivalCell?.textContent).toBe('ETA 9 Dec 2026');
  });

  it('PUR-T01 TC4 shows the key of a stage that has no word, and does not fail', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const unknownStageRow: InboundBoardRow = JSON.parse(
      JSON.stringify({ ...sample, stage: 'put_away' }),
    );
    const api: PurchasingReadApi = {
      inboundBoard: () =>
        Promise.resolve({
          rows: [unknownStageRow],
          nextPageToken: null,
        }),
      inboundSummary: () =>
        Promise.resolve({
          businessDate: '2026-12-09',
          expectedToday: 0,
          overdue: 0,
          unloading: 0,
          openGoodsReceipts: 0,
          openWithDiscrepancies: 0,
          unloadingAverageMinutes: null,
          activeTotal: 0,
          nextSevenDaysTotal: 0,
        }),
    };
    renderBoard(api);
    const table = await inboundTable();
    expect(within(table).getByText('put_away')).toBeInTheDocument();
  });

  it('PUR-T01 TC5 opens a row from its number, once', async () => {
    const rows = await sampleRows();
    const [first] = rows;
    if (!first) {
      throw new Error('The sample has no rows.');
    }
    const { onOpenRow } = renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();

    fireEvent.click(
      within(table).getByRole('button', { name: first.expectedReceiptNumber ?? 'unreachable' }),
    );

    expect(onOpenRow).toHaveBeenCalledTimes(1);
    expect(onOpenRow).toHaveBeenCalledWith(first);
  });

  it('PUR-T01 TC6 shows the error state with Retry when the board cannot be loaded', async () => {
    const api = new MemoryPurchasingReadApi();
    vi.spyOn(api, 'inboundBoard').mockRejectedValueOnce(new Error('The service is down.'));
    renderBoard(api);

    expect(await screen.findByText('Inbound documents could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await inboundTable()).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('PUR-T01 TC7 has no axe violations in %s', async (scheme) => {
    const { container } = renderBoard(new MemoryPurchasingReadApi(), vi.fn(), {
      colorScheme: scheme,
    });
    await inboundTable();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  it('PUR-T01c TC1 holds the table in a region named Inbound, with Load more in the same card', async () => {
    renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();

    const region = screen.getByRole('region', { name: 'Inbound' });
    expect(region).toContainElement(table);
    const card = region.parentElement;
    expect(card).toContainElement(screen.getByRole('button', { name: 'Load more' }));
    expect(region).not.toContainElement(screen.getByRole('button', { name: 'Load more' }));
  });

  it.each(['Supplier', 'Stage'])(
    'PUR-T01c TC3 labels the %s filter with visible text and finds it by that name',
    async (name) => {
      renderBoard(new MemoryPurchasingReadApi());
      await inboundTable();

      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
      expect(screen.getByText(name, { selector: 'label' })).toBeVisible();
    },
  );

  it('PUR-T01c TC4 says nothing is expected when there are no rows and no filter', async () => {
    renderBoard(apiOf([]));

    expect(await screen.findByText('Nothing is expected yet.')).toBeInTheDocument();
    expect(screen.queryByText('No inbound documents match.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('PUR-T01c TC4 says nothing matches when a filter finds none, and Clear filters restores the list', async () => {
    const rows = await sampleRows();
    const onlyExpected = rows.filter((row) => row.stage === 'expected');
    renderBoard(apiOf(onlyExpected));
    await inboundTable();

    // Active no longer offers Confirmed; Unloading on expected-only rows yields no match.
    await choose('Stage', 'Unloading');
    expect(await screen.findByText('No inbound documents match.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is expected yet.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    const table = await inboundTable();
    expect(bodyRows(table)).toHaveLength(onlyExpected.length);
  });

  it('PUR-T01c TC5 draws Expected as neutral and Unloading as info', async () => {
    const rows = await sampleRows();
    const expected = rows.find((row) => row.stage === 'expected');
    const unloading = rows.find((row) => row.stage === 'unloading');
    if (!expected || !unloading) {
      throw new Error('The sample has no expected or unloading row.');
    }
    renderBoard(apiOf([expected, unloading]));
    const table = await inboundTable();
    const expectedChip = within(table).getByText('Expected');
    const unloadingChip = within(table).getByText('Unloading');

    const reference = render(
      <UiKitProvider timeZone="UTC">
        <StatusChip tone="neutral" dot>
          Expected
        </StatusChip>
        <StatusChip tone="info" dot>
          Unloading
        </StatusChip>
      </UiKitProvider>,
    );
    expect(expectedChip.outerHTML).toBe(
      within(reference.container).getByText('Expected').outerHTML,
    );
    expect(unloadingChip.outerHTML).toBe(
      within(reference.container).getByText('Unloading').outerHTML,
    );
  });

  it('PUR-T01c TC6 orders the columns as the design allows and still opens a row from its number', async () => {
    const rows = await sampleRows();
    const [first] = rows;
    if (!first) {
      throw new Error('The sample has no rows.');
    }
    const { onOpenRow } = renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();

    expect(columnHeadersOf(table)).toEqual(boardColumnHeaders);
    fireEvent.click(
      within(table).getByRole('button', { name: first.expectedReceiptNumber ?? 'unreachable' }),
    );
    expect(onOpenRow).toHaveBeenCalledTimes(1);
  });

  it('PUR-T01d TC4 shows the Expected today and Unloading tiles from the summary among six', async () => {
    const api = new MemoryPurchasingReadApi();
    const summary = await api.inboundSummary();
    renderBoard(api);
    await inboundTable();

    const tiles = summaryTilesRoot();
    expect(tiles.children).toHaveLength(6);
    expect(within(tiles).getByText('Expected today')).toBeInTheDocument();
    expect(within(tiles).getByText('Unloading')).toBeInTheDocument();
    expect(screen.queryByText('Overdue')).not.toBeInTheDocument();
    expect(within(tiles).getByText(String(summary.expectedToday))).toBeInTheDocument();
    expect(within(tiles).getByText(`${summary.overdue} overdue`)).toBeInTheDocument();
    expect(within(tiles).getByText(String(summary.unloading))).toBeInTheDocument();
  });

  it('PUR-T01d TC5 marks the summary tiles as not loaded while the table still loads', async () => {
    const api = new MemoryPurchasingReadApi();
    vi.spyOn(api, 'inboundSummary').mockRejectedValueOnce(new Error('The service is down.'));
    renderBoard(api);

    expect(await screen.findAllByText('Could not be loaded')).toHaveLength(3);
    expect(screen.getByText('Expected today')).toBeInTheDocument();
    expect(screen.queryByText(/overdue/)).not.toBeInTheDocument();
    expect(await inboundTable()).toBeInTheDocument();
  });

  it('PUR-T01d TC6 shows purchase order numbers in order, or a dash when none', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const withOrders: InboundBoardRow = {
      ...sample,
      supplierDocumentRef: null,
      purchaseOrderNumbers: ['PO-0001', 'PO-0002'],
    };
    const withoutOrders: InboundBoardRow = {
      ...sample,
      expectedReceiptId: sample.goodsReceiptId,
      expectedReceiptNumber: 'ER-0099',
      purchaseOrderNumbers: [],
      supplierDocumentRef: null,
    };
    renderBoard(apiOf([withOrders, withoutOrders]));
    const table = await inboundTable();
    const rows = bodyRows(table);
    expect(rows[0]?.querySelectorAll('td')[2]?.textContent).toBe('PO-0001, PO-0002');
    expect(rows[1]?.querySelectorAll('td')[2]?.textContent).toBe('—');
  });

  it('PUR-T01d TC8 shows package counts or a dash, and no Declared units header', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const emptyPackages: InboundBoardRow = { ...sample, packageCounts: [], declaredUnitCount: 0 };
    const withPackages: InboundBoardRow = {
      ...sample,
      expectedReceiptId: sample.goodsReceiptId,
      expectedReceiptNumber: 'ER-0098',
      packageCounts: [
        { typeKey: 'unit_a', count: 2 },
        { typeKey: 'unit_b', count: 1 },
      ],
      declaredUnitCount: 3,
    };
    renderBoard(apiOf([emptyPackages, withPackages]));
    const table = await inboundTable();
    expect(within(table).queryByRole('columnheader', { name: 'Declared units' })).toBeNull();
    expect(within(table).getByRole('columnheader', { name: 'Packages' })).toBeInTheDocument();
    const rows = bodyRows(table);
    expect(rows[0]?.querySelectorAll('td')[4]?.textContent).toBe('—');
    expect(rows[1]?.querySelectorAll('td')[4]?.textContent).toBe('2 unit_a, 1 unit_b');
  });

  it('PUR-T01d TC9 shows the arrival time in the branch time zone', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const utcRow: InboundBoardRow = {
      ...sample,
      arrivedAt: '2026-12-01T08:12:00.000Z',
      confirmedAt: null,
      isLate: false,
    };
    const { unmount } = renderBoard(apiOf([utcRow]));
    const utcTable = await inboundTable();
    expect(within(utcTable).getByText('Arrived 1 Dec 2026, 08:12')).toBeInTheDocument();
    unmount();

    const kolkataRow: InboundBoardRow = {
      ...sample,
      arrivedAt: '2026-12-01T20:00:00.000Z',
      confirmedAt: null,
      isLate: false,
    };
    const kolkata = renderBoard(apiOf([kolkataRow]), vi.fn(), {
      colorScheme: 'light',
      timeZone: 'Asia/Kolkata',
    });
    const kolkataTable = await inboundTable();
    expect(within(kolkataTable).getByText('Arrived 2 Dec 2026, 01:30')).toBeInTheDocument();
    kolkata.unmount();

    const noStart: InboundBoardRow = {
      ...sample,
      arrivedAt: null,
      confirmedAt: null,
      isLate: false,
    };
    renderBoard(apiOf([noStart]));
    const noStartTable = await inboundTable();
    expect(within(noStartTable).queryByText(/Arrived/)).not.toBeInTheDocument();
  });

  it('PUR-T01d TC10 shows Late only when the server sets isLate', async () => {
    const [sample] = await sampleRows();
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const lateRow: InboundBoardRow = {
      ...sample,
      expectedArrivalDate: '2026-01-01',
      isLate: true,
      stage: 'expected',
      receivingStartedAt: null,
    };
    const notLateRow: InboundBoardRow = {
      ...sample,
      expectedReceiptId: sample.goodsReceiptId,
      expectedReceiptNumber: 'ER-0097',
      expectedArrivalDate: '2020-01-01',
      isLate: false,
      stage: 'expected',
      receivingStartedAt: null,
    };
    renderBoard(apiOf([lateRow, notLateRow]));
    const table = await inboundTable();
    const [lateBody, notLateBody] = bodyRows(table);
    if (!lateBody || !notLateBody) {
      throw new Error('The table needs two rows.');
    }
    expect(within(lateBody).getByText('Late')).toBeInTheDocument();
    expect(within(notLateBody).queryByText('Late')).not.toBeInTheDocument();
  });

  it('PUR-T01d TC11 orders the columns as the mockup allows', async () => {
    renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();
    expect(columnHeadersOf(table)).toEqual(boardColumnHeaders);
  });

  it.each(['light', 'dark'] as const)(
    'PUR-T01d TC12 has no axe violations in %s with tiles and a Late chip',
    async (scheme) => {
      const [sample] = await sampleRows();
      if (!sample) {
        throw new Error('The sample has no rows.');
      }
      const lateRow: InboundBoardRow = {
        ...sample,
        isLate: true,
        stage: 'expected',
        receivingStartedAt: null,
      };
      const { container } = renderBoard(apiOf([lateRow]), vi.fn(), { colorScheme: scheme });
      await inboundTable();
      expect(screen.getByText('Expected today')).toBeInTheDocument();
      expect(screen.getByText(/overdue/)).toBeInTheDocument();
      expect(screen.getByText('Late')).toBeInTheDocument();
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it('PUR-T01e TC5 opens on Active, switches tabs, and hides dates on Next 7 days', async () => {
    const api = new MemoryPurchasingReadApi();
    const nextWeekRows = (
      await api.inboundBoard({
        pageSize: fullPage,
        stages: ['expected', 'unloading', 'in_review', 'part_received'],
        arrivalWindow: 'next_7_days',
      })
    ).rows;
    renderBoard(api);
    const table = await inboundTable();
    const tablist = screen.getByRole('tablist', { name: 'View' });
    expect(within(tablist).getByRole('tab', { name: /^Active/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(table).queryByText('Confirmed')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    const historyTable = await inboundTable();
    for (const row of bodyRows(historyTable)) {
      expect(within(row).getByText('Confirmed')).toBeInTheDocument();
    }
    expect(screen.queryByRole('combobox', { name: 'Stage' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /^Next 7 days/ }));
    const nextTable = await inboundTable();
    expect(within(nextTable).queryByText('Confirmed')).not.toBeInTheDocument();
    expect(bodyRows(nextTable)).toHaveLength(nextWeekRows.length);
    await userEvent.click(screen.getByRole('combobox', { name: 'Stage' }));
    expect(await screen.findByTitle('Expected')).toBeInTheDocument();
    expect(screen.getByTitle('Unloading')).toBeInTheDocument();
    expect(screen.getByTitle('In review')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Arrival from/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Arrival to/)).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /^Active/ }));
    await user.keyboard('{ArrowRight}');
    const inTransit = screen.getByRole('tab', { name: /In transit$/ });
    expect(inTransit).toHaveFocus();
    expect(inTransit).toHaveAttribute('aria-selected', 'false');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('tab', { name: /In transit$/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('PUR-T01e TC6 clearing the stage when switching tabs keeps the supplier', async () => {
    const api = new MemoryPurchasingReadApi();
    const spy = vi.spyOn(api, 'inboundBoard');
    renderBoard(api);
    await inboundTable();
    await choose('Stage', 'Unloading');
    await choose('Supplier', 'SUP-002 Second Supplier');
    const supplierId = spy.mock.calls.at(-1)?.[0]?.supplierId;
    expect(supplierId).toBeTruthy();

    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    await userEvent.click(screen.getByRole('tab', { name: /^Active/ }));

    await waitFor(() => {
      const last = spy.mock.calls.at(-1)?.[0];
      expect(last?.stages).toEqual(['expected', 'unloading', 'in_review', 'part_received']);
      expect(last?.supplierId).toBe(supplierId);
    });
    expect(screen.getByRole('combobox', { name: 'Stage' })).not.toHaveTextContent('Unloading');
  });

  it('PUR-T01e TC7 search finds by receipt and purchase order, trims blanks, and blocks a long search', async () => {
    const api = new MemoryPurchasingReadApi();
    const spy = vi.spyOn(api, 'inboundBoard');
    const rows = await sampleRows();
    const withReceipt = rows.find((row) => row.expectedReceiptNumber !== null);
    const withOrder = rows.find((row) => row.purchaseOrderNumbers.length > 0);
    if (!withReceipt?.expectedReceiptNumber || !withOrder) {
      throw new Error('The sample needs a receipt number and a purchase order.');
    }

    renderBoard(api);
    await inboundTable();
    const search = screen.getByRole('textbox', { name: 'Search' });
    expect(screen.getByText('Search', { selector: 'label' })).toBeVisible();
    expect(
      screen.getByText('Expected receipt, purchase order or supplier document number'),
    ).toBeInTheDocument();

    fireEvent.change(search, { target: { value: withReceipt.expectedReceiptNumber } });
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Inbound' }))).toHaveLength(1);
    });

    fireEvent.change(search, { target: { value: withOrder.purchaseOrderNumbers[0] ?? '' } });
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Inbound' })).length).toBeGreaterThan(0);
    });

    fireEvent.change(search, { target: { value: '   ' } });
    await waitFor(() => {
      const lastQuery = spy.mock.calls.at(-1)?.[0];
      expect(lastQuery?.search).toBeUndefined();
    });

    fireEvent.change(search, { target: { value: 'a'.repeat(100) } });
    await waitFor(() => {
      expect(spy.mock.calls.at(-1)?.[0]?.search).toHaveLength(100);
    });
    const callsAtHundred = spy.mock.calls.length;
    fireEvent.change(search, { target: { value: 'a'.repeat(101) } });
    expect(screen.getByText('A search is at most 100 characters.')).toBeInTheDocument();
    expect(spy.mock.calls.length).toBe(callsAtHundred);
  });

  it('PUR-T01e TC8 empty text follows the tab, and Clear filters keeps the tab', async () => {
    const rows = await sampleRows();
    const openOnly = rows.filter((row) => row.stage !== 'confirmed');
    const { unmount } = renderBoard(apiOf(openOnly));
    await inboundTable();
    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText('No receipts are confirmed yet.')).toBeInTheDocument();
    unmount();

    const [sample] = rows;
    if (!sample) {
      throw new Error('The sample has no rows.');
    }
    const outsideWindow: InboundBoardRow = {
      ...sample,
      stage: 'expected',
      expectedArrivalDate: '2026-11-01',
      isLate: true,
      receivingStartedAt: null,
    };
    const outside = renderBoard(apiOf([outsideWindow]));
    await userEvent.click(screen.getByRole('tab', { name: /^Next 7 days/ }));
    expect(await screen.findByText('Nothing is expected in the next 7 days.')).toBeInTheDocument();
    outside.unmount();

    renderBoard(new MemoryPurchasingReadApi());
    await inboundTable();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: 'NO-SUCH-RECEIPT' },
    });
    expect(await screen.findByText('No inbound documents match.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('tab', { name: /^Active/ })).toHaveAttribute('aria-selected', 'true');
    expect(await inboundTable()).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'PUR-T01e TC10 has no axe violations in %s on Active and on History',
    async (scheme) => {
      const { container } = renderBoard(new MemoryPurchasingReadApi(), vi.fn(), {
        colorScheme: scheme,
      });
      await inboundTable();
      const activeResults = await axe.run(container, { resultTypes: ['violations'] });
      expect(activeResults.violations, JSON.stringify(activeResults.violations, null, 2)).toEqual(
        [],
      );

      await userEvent.click(screen.getByRole('tab', { name: 'History' }));
      await inboundTable();
      const historyResults = await axe.run(container, { resultTypes: ['violations'] });
      expect(historyResults.violations, JSON.stringify(historyResults.violations, null, 2)).toEqual(
        [],
      );
    },
  );

  it('#748 TC1 shows the tabs in order, with counts as the mockup draws them', async () => {
    const api = new MemoryPurchasingReadApi();
    const summary = await api.inboundSummary();
    renderBoard(api);
    await inboundTable();

    const tablist = screen.getByRole('tablist', { name: 'View' });
    const names = within(tablist)
      .getAllByRole('tab')
      .map((tab) => tab.textContent);
    expect(names).toEqual([
      `Active (${summary.activeTotal})`,
      'In transit',
      `Next 7 days (${summary.nextSevenDaysTotal})`,
      'History',
    ]);
  });

  it('#748 TC2 a search narrows the table and leaves the tab counts as they were', async () => {
    const api = new MemoryPurchasingReadApi();
    const summary = await api.inboundSummary();
    const [first] = await sampleRows();
    if (!first?.expectedReceiptNumber) {
      throw new Error('The sample needs a receipt number.');
    }
    renderBoard(api);
    await inboundTable();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: first.expectedReceiptNumber },
    });
    await waitFor(() => {
      expect(bodyRows(screen.getByRole('table', { name: 'Inbound' }))).toHaveLength(1);
    });

    expect(screen.getByRole('tab', { name: `Active (${summary.activeTotal})` })).toBeVisible();
    expect(
      screen.getByRole('tab', { name: `Next 7 days (${summary.nextSevenDaysTotal})` }),
    ).toBeVisible();
  });

  it('#748 TC3 In transit asks the board for nothing and says tracking is not set up', async () => {
    const api = new MemoryPurchasingReadApi();
    const board = vi.spyOn(api, 'inboundBoard');
    renderBoard(api);
    await inboundTable();
    const callsBefore = board.mock.calls.length;

    await userEvent.click(screen.getByRole('tab', { name: 'In transit' }));

    expect(await screen.findByText('Vehicle tracking is not set up yet')).toBeInTheDocument();
    expect(board.mock.calls).toHaveLength(callsBefore);
    expect(screen.getByRole('tab', { name: 'In transit' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('textbox', { name: 'Search' })).not.toBeInTheDocument();
  });

  it('#748 TC4 puts Search and a disabled Category in one row, with Supplier and Stage in a second', async () => {
    renderBoard(new MemoryPurchasingReadApi());
    await inboundTable();

    const search = screen.getByRole('textbox', { name: 'Search' });
    const category = screen.getByRole('combobox', { name: 'Category' });
    const supplier = screen.getByRole('combobox', { name: 'Supplier' });
    const stage = screen.getByRole('combobox', { name: 'Stage' });
    const firstRow = search.closest('.lq-list-toolbar');
    const secondRow = supplier.closest('.lq-filter-row');
    if (!(firstRow instanceof HTMLElement)) {
      throw new Error('The search is not in a toolbar row.');
    }
    expect(secondRow).not.toBe(firstRow);
    expect(firstRow).toContainElement(category);
    expect(secondRow).toContainElement(stage);
    expect(secondRow).toContainElement(screen.getByLabelText(/Arrival from/));
    expect(within(firstRow).getByText('All categories')).toBeInTheDocument();
    expect(category).toBeDisabled();
    expect(category).toHaveAccessibleDescription('Categories are not set up yet');
    expect(within(firstRow).getByText('Categories are not set up yet')).toBeVisible();
  });

  it('#748 TC6 changing the tab clears the stage filter and keeps the search', async () => {
    const api = new MemoryPurchasingReadApi();
    const board = vi.spyOn(api, 'inboundBoard');
    renderBoard(api);
    await inboundTable();
    await choose('Stage', 'Unloading');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'ER' } });

    await userEvent.click(screen.getByRole('tab', { name: /^Next 7 days/ }));

    await waitFor(() => {
      const last = board.mock.calls.at(-1)?.[0];
      expect(last?.arrivalWindow).toBe('next_7_days');
      expect(last?.stages).toEqual(['expected', 'unloading', 'in_review', 'part_received']);
      expect(last?.search).toBe('ER');
    });
    expect(screen.getByRole('combobox', { name: 'Stage' })).not.toHaveTextContent('Unloading');
  });

  it('#748 TC7 when the summary fails, the tabs show without counts and the table still loads', async () => {
    const api = new MemoryPurchasingReadApi();
    vi.spyOn(api, 'inboundSummary').mockRejectedValue(new Error('The service is down.'));
    renderBoard(api);

    expect(await inboundTable()).toBeInTheDocument();
    const names = within(screen.getByRole('tablist', { name: 'View' }))
      .getAllByRole('tab')
      .map((tab) => tab.textContent);
    expect(names).toEqual(['Active', 'In transit', 'Next 7 days', 'History']);
  });
});
