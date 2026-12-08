import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingReadApi,
  PurchaseOrderList,
  type PurchaseOrderListApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

const firstPageSize = 50;

afterEach(() => {
  cleanup();
});

function renderList(
  api: PurchaseOrderListApi,
  onOpenOrder = vi.fn(),
  options: { colorScheme?: UiKitProviderProps['colorScheme'] } = {},
) {
  return {
    ...render(
      <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
        <PurchaseOrderList api={api} onOpenOrder={onOpenOrder} />
      </UiKitProvider>,
    ),
    onOpenOrder,
  };
}

async function orderTable() {
  return screen.findByRole('table', { name: 'Purchase orders' });
}

function orderBodyRows(table: HTMLElement): HTMLTableRowElement[] {
  const rows: HTMLTableRowElement[] = [];
  for (const node of table.querySelectorAll('tbody tr')) {
    if (node instanceof HTMLTableRowElement) {
      rows.push(node);
    }
  }
  return rows;
}

async function pickFilter(selectName: string, optionLabel: string) {
  const field = screen.getByRole('combobox', { name: selectName });
  await userEvent.click(field);
  await userEvent.click(await screen.findByTitle(optionLabel));
}

describe('purchase order list', () => {
  it('#292 TC1 filters by status and supplier, and pages with Load more', async () => {
    const api = new MemoryPurchasingReadApi();
    const confirmed = (await api.purchaseOrders({ pageSize: 100, status: 'confirmed' })).rows;
    const confirmedFromSecond = confirmed.filter((row) => row.supplier.code === 'SUP-002');
    const totalCount = (await api.purchaseOrders({ pageSize: 100 })).rows.length;

    renderList(api);
    const table = await orderTable();
    expect(orderBodyRows(table)).toHaveLength(firstPageSize);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(orderBodyRows(table)).toHaveLength(totalCount);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    await pickFilter('Status', 'Confirmed');
    await waitFor(() => {
      expect(orderBodyRows(screen.getByRole('table', { name: 'Purchase orders' }))).toHaveLength(
        confirmed.length,
      );
    });

    await pickFilter('Supplier', 'SUP-002 Second Supplier');
    await waitFor(() => {
      expect(orderBodyRows(screen.getByRole('table', { name: 'Purchase orders' }))).toHaveLength(
        confirmedFromSecond.length,
      );
    });
  });

  it('#292 TC2 opens a row from its number through onOpenOrder', async () => {
    const orders = (await new MemoryPurchasingReadApi().purchaseOrders({ pageSize: 100 })).rows;
    const numbered = orders.find((row) => row.number !== null);
    if (!numbered?.number) {
      throw new Error('The sample has no numbered order.');
    }
    const { onOpenOrder } = renderList(new MemoryPurchasingReadApi());
    const table = await orderTable();

    fireEvent.click(within(table).getByRole('button', { name: numbered.number }));

    expect(onOpenOrder).toHaveBeenCalledTimes(1);
    expect(onOpenOrder).toHaveBeenCalledWith(numbered);
  });

  it.each(['light', 'dark'] as const)('#292 TC3 has no axe violations in %s', async (scheme) => {
    const { container } = renderList(new MemoryPurchasingReadApi(), vi.fn(), {
      colorScheme: scheme,
    });
    await orderTable();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
