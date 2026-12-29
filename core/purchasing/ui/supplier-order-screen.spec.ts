// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { SupplierPortalOrderDetail, SupplierPortalOrderLine } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { MemorySupplierPortalApi } from './memory-supplier-portal-api';
import { SupplierHomeScreen } from './supplier-home-screen';
import { SupplierOrderScreen } from './supplier-order-screen';
import { sampleSupplierPortalOrder, supplierPortalSampleIds } from './supplier-portal-sample';

afterEach(cleanup);

const { branch, orderPartlyReceived } = supplierPortalSampleIds;

function pricedLine(
  line: SupplierPortalOrderLine,
  amount: string,
): SupplierPortalOrderLine {
  return { ...line, unitPrice: { amount, currency: 'EUR', unit: line.orderedQuantity.unit } };
}

function orderWithPrices(
  prices: ReadonlyArray<string | null>,
): SupplierPortalOrderDetail {
  const sample = sampleSupplierPortalOrder();
  return {
    ...sample,
    lines: sample.lines.map((line, index) => {
      const amount = prices[index];
      if (amount === undefined || amount === null) {
        return { ...line, unitPrice: null };
      }
      return pricedLine(line, amount);
    }),
  };
}

function renderOrder(order: SupplierPortalOrderDetail) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      children: createElement(SupplierOrderScreen, {
        api: { order: () => Promise.resolve(order) },
        purchaseOrderId: orderPartlyReceived,
        branchNames: { [branch]: 'Branch Alpha' },
        homeHref: '/portal',
        onBack: () => undefined,
      }),
    }),
  );
}

async function linesTable() {
  return screen.findByRole('table', { name: 'Lines' });
}

function columnIndex(table: HTMLElement, header: string): number {
  return within(table)
    .getAllByRole('columnheader')
    .findIndex((cell) => cell.textContent === header);
}

function priceCells(table: HTMLElement): HTMLElement[] {
  const index = columnIndex(table, 'Unit price');
  const [, ...rows] = within(table).getAllByRole('row');
  return rows.map((row) => {
    const cell = within(row).getAllByRole('cell')[index];
    if (cell === undefined) {
      throw new Error('The lines table has no Unit price cell.');
    }
    return cell;
  });
}

describe('the price column on the supplier order page', () => {
  it('#2123 TC1 shows a stored price with trailing zeros removed', async () => {
    renderOrder(orderWithPrices(['12.500000', null, null, null]));
    const table = await linesTable();

    expect(columnIndex(table, 'Unit price')).toBeGreaterThan(-1);
    expect(priceCells(table)[0]?.textContent).toBe('12.5 EUR per MTR');
  });

  it('#2123 TC2 leaves a line with no price blank', async () => {
    renderOrder(orderWithPrices(['12.500000', null, null, null]));
    const table = await linesTable();
    const unpriced = priceCells(table)[1];

    expect(unpriced?.textContent).toBe('');
    expect(unpriced?.textContent).not.toMatch(/\d/);
  });

  it('#2123 TC3 shows no total, no tax, and no price on the home orders table', async () => {
    renderOrder(orderWithPrices(['12.500000', null, null, null]));
    await linesTable();

    expect(screen.queryByText(/total/i)).toBeNull();
    expect(screen.queryByText(/tax/i)).toBeNull();

    cleanup();
    render(
      createElement(UiKitProvider, {
        timeZone: 'UTC',
        children: createElement(SupplierHomeScreen, {
          api: new MemorySupplierPortalApi(),
          branchName: 'Main Branch',
          onNewPackingList: () => undefined,
          onOpenGatePass: () => undefined,
          onOpenOrder: () => undefined,
        }),
      }),
    );
    const orders = await screen.findByRole('table', { name: 'Purchase orders' });

    expect(within(orders).queryByText('Unit price')).toBeNull();
    expect(within(orders).queryByText(/EUR/)).toBeNull();
  });

  it('#2123 TC4 draws the price as plain text', async () => {
    renderOrder(orderWithPrices(['12.500000', null, null, null]));
    const table = await linesTable();
    const priced = priceCells(table)[0];

    expect(priced).toBeDefined();
    if (priced === undefined) {
      return;
    }
    expect(within(priced).queryByRole('textbox')).toBeNull();
    expect(within(priced).queryByRole('button')).toBeNull();
    expect(priced.querySelector('input')).toBeNull();
  });

  it('#2123 TC5 still draws the Unit price header when no line has a price', async () => {
    renderOrder(orderWithPrices([null, null, null, null]));
    const table = await linesTable();

    expect(columnIndex(table, 'Unit price')).toBeGreaterThan(-1);
    expect(priceCells(table).map((cell) => cell.textContent)).toEqual(['', '', '', '']);
  });
});
