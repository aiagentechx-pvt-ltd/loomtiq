import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supplierPortalErrors } from '@loomtiq/contracts';
import {
  MemorySupplierPortalApi,
  sampleSupplierPortalOrder,
  SupplierHomeScreen,
  SupplierOrderScreen,
  SupplierPortalRateLimitedError,
  supplierPortalSampleIds,
  type SupplierPortalApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const { branch, orderPartlyReceived } = supplierPortalSampleIds;
const unknownOrderId = '0199b2a0-7c31-7abc-8def-0000000000ff';

function renderOrder(
  api: Pick<SupplierPortalApi, 'order'>,
  purchaseOrderId: string = orderPartlyReceived,
) {
  const onBack = vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC">
      <SupplierOrderScreen
        api={api}
        purchaseOrderId={purchaseOrderId}
        branchNames={{ [branch]: 'Branch Alpha' }}
        homeHref="/portal"
        onBack={onBack}
      />
    </UiKitProvider>,
  );
  return { ...view, onBack };
}

describe('one order on the supplier portal', () => {
  it('#1816 TC1 opens an order from the supplier home', async () => {
    const onOpenOrder = vi.fn();
    render(
      <UiKitProvider timeZone="UTC">
        <SupplierHomeScreen
          api={new MemorySupplierPortalApi()}
          branchName="Main Branch"
          onNewPackingList={vi.fn()}
          onOpenGatePass={vi.fn()}
          onOpenOrder={onOpenOrder}
        />
      </UiKitProvider>,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'PO-00001' }));

    expect(onOpenOrder).toHaveBeenCalledExactlyOnceWith(orderPartlyReceived);
  });

  it('#1816 TC1 shows the lines with their ordered, received and open quantities', async () => {
    renderOrder(new MemorySupplierPortalApi());

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Purchase order · PO-00001' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Branch Alpha')).toBeInTheDocument();
    const [, ...rows] = within(screen.getByRole('table', { name: 'Lines' })).getAllByRole('row');
    const cellsOf = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(rows.map(cellsOf)).toEqual([
      ['1', 'ITEM-001 Sample item 1', '2,800 m', '0 m', '2,800 m', '12.5 EUR per MTR', '12 Dec 2026', 'Open'],
      ['2', 'ITEM-002 Sample item 2', '1,200.5 m', '400.25 m', '800.25 m', '', '12 Dec 2026', 'Open'],
      ['3', 'ITEM-003 Sample item 3', '600 m', '600 m', '0 m', '', '12 Dec 2026', 'Fully received'],
      ['4', 'ITEM-004 Sample item 4', '900 m', '850 m', '—', '', '—', 'Closed'],
    ]);
  });

  it('#1816 TC3 says when an order is not found, with a way back', async () => {
    const { onBack } = renderOrder(new MemorySupplierPortalApi(), unknownOrderId);

    expect(await screen.findByText('That purchase order was not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Supplier portal' })).toHaveAttribute(
      'href',
      '/portal',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Back to the supplier portal' }));

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('#1816 TC3 offers a failed read again', async () => {
    const order = vi
      .fn<SupplierPortalApi['order']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(sampleSupplierPortalOrder());
    renderOrder({ order });

    expect(await screen.findByText('The purchase order could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'Lines' })).toBeInTheDocument();
  });

  it('#1816 TC3 shows the wait message when the portal answers too many requests', async () => {
    const limited = new SupplierPortalRateLimitedError(supplierPortalErrors.rateLimited.message);
    renderOrder({ order: () => Promise.reject(limited) });

    expect(await screen.findByText(supplierPortalErrors.rateLimited.message)).toBeInTheDocument();
  });

  it('#1816 TC1 has no axe violations', async () => {
    const { container } = renderOrder(new MemorySupplierPortalApi());
    await screen.findByRole('table', { name: 'Lines' });

    expect((await axe.run(container)).violations).toEqual([]);
  });
});
