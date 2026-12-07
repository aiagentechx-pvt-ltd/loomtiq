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
const sampleRowCount = 55;
const fullPage = 100;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderBoard(
  api: PurchasingReadApi,
  onOpenRow = vi.fn(),
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <InboundBoard api={api} onOpenRow={onOpenRow} />
    </UiKitProvider>,
  );
  return { ...view, onOpenRow };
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

describe('inbound board', () => {
  it('PUR-T01 TC2 pages with a cursor: Load more appends the rest and then disappears', async () => {
    renderBoard(new MemoryPurchasingReadApi());
    const table = await inboundTable();
    expect(bodyRows(table)).toHaveLength(firstPageSize);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(sampleRowCount);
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

  it('PUR-T01 TC4 shows a missing vehicle as a dash and a missing expected receipt as its goods receipt number', async () => {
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
    };
    renderBoard(apiOf([row]));
    const table = await inboundTable();
    const [bodyRow] = bodyRows(table);
    if (!bodyRow) {
      throw new Error('The table has no row.');
    }

    expect(within(bodyRow).getByRole('button', { name: 'GRN-0042' })).toBeInTheDocument();
    const vehicleCell = bodyRow.querySelectorAll('td')[7];
    expect(vehicleCell?.textContent).toBe('—');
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
    const { container } = renderBoard(new MemoryPurchasingReadApi(), vi.fn(), scheme);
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
    const unconfirmed = rows.filter((row) => row.stage !== 'confirmed');
    renderBoard(apiOf(unconfirmed));
    await inboundTable();

    await choose('Stage', 'Confirmed');
    expect(await screen.findByText('No inbound documents match.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is expected yet.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    const table = await inboundTable();
    expect(bodyRows(table)).toHaveLength(unconfirmed.length);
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

    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual([
      'Expected receipt',
      'Supplier',
      'Supplier document',
      'Declared units',
      'Expected arrival',
      'Stage',
      'Goods receipt',
      'Vehicle',
      'Lines',
    ]);
    fireEvent.click(
      within(table).getByRole('button', { name: first.expectedReceiptNumber ?? 'unreachable' }),
    );
    expect(onOpenRow).toHaveBeenCalledTimes(1);
  });
});
