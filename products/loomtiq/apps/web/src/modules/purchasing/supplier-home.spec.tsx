import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supplierPortalErrors } from '@loomtiq/contracts';
import {
  emptySupplierPortalHome,
  MemorySupplierPortalApi,
  SupplierHomeScreen,
  SupplierPortalRateLimitedError,
  supplierPortalSampleIds,
  type SupplierPortalApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderHome(api: SupplierPortalApi, scheme: 'light' | 'dark' = 'light') {
  const onNewPackingList = vi.fn();
  const onOpenGatePass = vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={scheme}>
      <SupplierHomeScreen
        api={api}
        branchName="Main Branch"
        branchNames={{ [supplierPortalSampleIds.branch]: 'Branch Alpha' }}
        onNewPackingList={onNewPackingList}
        onOpenOrder={vi.fn()}
        onOpenGatePass={onOpenGatePass}
      />
    </UiKitProvider>,
  );
  return { ...view, onNewPackingList, onOpenGatePass };
}

function failingApi(error: Error): SupplierPortalApi {
  return { ...new MemorySupplierPortalApi(), home: () => Promise.reject(error) };
}

function tileOf(label: string): HTMLElement {
  const tile = screen.getByText(label).parentElement;
  if (!tile) {
    throw new Error(`The tile ${label} was not found.`);
  }
  return tile;
}

function rowOf(table: HTMLElement, text: string): HTMLElement {
  const row = within(table).getByText(text).closest('tr');
  if (!row) {
    throw new Error(`The row ${text} was not found.`);
  }
  return row;
}

describe('supplier home screen', () => {
  it('SUP-W01 TC1 shows the heading, both tiles and both tables for the sample', async () => {
    renderHome(new MemorySupplierPortalApi());

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'First Supplier — shipping to Main Branch',
      }),
    ).toBeInTheDocument();
    expect(within(tileOf('Open orders')).getByText('2')).toBeInTheDocument();
    expect(within(tileOf('Shipments without a gate pass')).getByText('1')).toBeInTheDocument();
    const orders = screen.getByRole('table', { name: 'Purchase orders' });
    expect(within(orders).getByText('PO-00001')).toBeInTheDocument();
    expect(within(orders).getByText('PO-00002')).toBeInTheDocument();
    expect(within(orders).getAllByText('Branch Alpha')).toHaveLength(2);
    const shipments = screen.getByRole('table', { name: 'My shipments' });
    expect(within(shipments).getByText('ER-00001')).toBeInTheDocument();
    expect(within(shipments).getByText('PO-00001, PO-00002')).toBeInTheDocument();
    expect(within(shipments).getByText('DOC-0003')).toBeInTheDocument();
  });

  it('SUP-W01 TC1 calls onOpenGatePass with the expected receipt and onNewPackingList', async () => {
    const { onNewPackingList, onOpenGatePass } = renderHome(new MemorySupplierPortalApi());
    await screen.findByRole('table', { name: 'My shipments' });

    await userEvent.click(screen.getByRole('button', { name: 'Gate pass for ER-00002' }));
    await userEvent.click(screen.getByRole('button', { name: 'New packing list' }));

    expect(onOpenGatePass).toHaveBeenCalledExactlyOnceWith(
      supplierPortalSampleIds.shipmentWithPass,
    );
    expect(onNewPackingList).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', { name: 'Gate pass for DOC-0003' }),
    ).not.toBeInTheDocument();
  });

  it('SUP-W01 TC1 shows the Gate pass button only for a submitted shipment or one with a pass', async () => {
    renderHome(new MemorySupplierPortalApi());
    const shipments = await screen.findByRole('table', { name: 'My shipments' });

    expect(screen.getByRole('button', { name: 'Gate pass for ER-00001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gate pass for ER-00002' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Gate pass for ER-00003' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Gate pass for ER-00004' }),
    ).not.toBeInTheDocument();
    expect(within(rowOf(shipments, 'ER-00003')).getByText('Received')).toBeInTheDocument();
    expect(within(rowOf(shipments, 'ER-00004')).getByText('Voided')).toBeInTheDocument();
    expect(within(rowOf(shipments, 'DOC-0003')).getByText('Draft')).toBeInTheDocument();
  });

  it('SUP-W01 TC2 shows the empty texts when there are no orders and no shipments', async () => {
    renderHome(new MemorySupplierPortalApi({ home: emptySupplierPortalHome() }));

    expect(await screen.findByText('No open purchase orders.')).toBeInTheDocument();
    expect(screen.getByText('No shipments yet.')).toBeInTheDocument();
    expect(within(tileOf('Open orders')).getByText('0')).toBeInTheDocument();
  });

  it('SUP-W01 TC2 shows an inline error with Retry for a failed read, and Retry reads again', async () => {
    const home = vi
      .fn<SupplierPortalApi['home']>()
      .mockRejectedValueOnce(new Error('The supplier home could not be loaded.'))
      .mockImplementation(() => new MemorySupplierPortalApi().home());
    renderHome({ ...new MemorySupplierPortalApi(), home });

    expect(await screen.findByText('The supplier home could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'My shipments' })).toBeInTheDocument();
    expect(home).toHaveBeenCalledTimes(2);
  });

  it('SUP-W01 TC3 shows the rate_limited message for a 429', async () => {
    renderHome(
      failingApi(new SupplierPortalRateLimitedError(supplierPortalErrors.rateLimited.message)),
    );

    expect(await screen.findByText(supplierPortalErrors.rateLimited.message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('SUP-W01 TC4 gives each table headers and each button a name', async () => {
    renderHome(new MemorySupplierPortalApi());
    const orders = await screen.findByRole('table', { name: 'Purchase orders' });
    const shipments = screen.getByRole('table', { name: 'My shipments' });

    expect(
      within(orders)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Order', 'Branch', 'Order date', 'Lines', 'Open lines', 'Next expected']);
    expect(
      within(shipments)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Packing list', 'Orders', 'Packages', 'Vehicle', 'Status', 'Gate pass']);
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
    }
  });

  it.each(['light', 'dark'] as const)('SUP-W01 TC4 has no axe violations in %s', async (scheme) => {
    const { container } = renderHome(new MemorySupplierPortalApi(), scheme);
    await screen.findByRole('table', { name: 'My shipments' });

    await waitFor(async () => {
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations).toEqual([]);
    });
  });
});
