import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemorySupplierPortalApi, supplierPortalSampleIds } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import SupplierGatePassPage from './supplier-gate-pass-page';
import SupplierHomePage from './supplier-home-page';
import SupplierOrderPage from './supplier-order-page';
import SupplierPackingListPage from './supplier-packing-list-page';

const supplier = { id: 'party-1', code: 'SUP-0001', name: 'First Supplier' };

const session = vi.hoisted(
  (): { menu: Pick<MenuResponse, 'menus' | 'user' | 'branches' | 'activeBranchId'> | null } => ({
    menu: null,
  }),
);

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpSupplierPortalApi: () => new MemorySupplierPortalApi(),
}));

vi.mock('../../session/session', () => ({ useSession: () => ({ menu: session.menu }) }));

afterEach(() => {
  cleanup();
  session.menu = null;
});

function asSupplier() {
  session.menu = {
    activeBranchId: supplierPortalSampleIds.branch,
    branches: [supplierPortalSampleIds.branch],
    menus: [{ module: 'purchasing', menu: 'supplier-portal', actions: ['view'] }],
    user: { id: 'user-1', loginId: 'SUP-0001.asha', tenantId: 'tenant-1', party: supplier },
  };
}

function Where() {
  return <p>{`at:${useLocation().pathname}`}</p>;
}

function renderAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/purchasing/supplier" element={<SupplierHomePage />} />
          <Route path="/purchasing/supplier/orders/*" element={<SupplierOrderPage />} />
          <Route path="/purchasing/supplier/packing-list" element={<SupplierPackingListPage />} />
          <Route path="/purchasing/supplier/gate-pass/*" element={<SupplierGatePassPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('supplier portal pages', () => {
  it('SUP-W03 TC4 New packing list opens the packing-list page', async () => {
    asSupplier();
    renderAt('/purchasing/supplier');
    fireEvent.click(await screen.findByRole('button', { name: 'New packing list' }));
    expect(screen.getByText('at:/purchasing/supplier/packing-list')).toBeInTheDocument();
    expect(await screen.findByText('New packing list for First Supplier')).toBeInTheDocument();
  });

  it('#1817 TC1 opens an order for a supplier from its home, with a crumb to the home', async () => {
    asSupplier();
    renderAt('/purchasing/supplier');
    fireEvent.click(await screen.findByRole('button', { name: 'PO-00001' }));

    expect(
      screen.getByText(
        `at:/purchasing/supplier/orders/${supplierPortalSampleIds.orderPartlyReceived}`,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Lines' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Supplier portal' })).toHaveAttribute(
      'href',
      '/purchasing/supplier',
    );
  });

  it('#1817 TC1 leads back to the home from an order that is not found', async () => {
    asSupplier();
    renderAt('/purchasing/supplier/orders/unknown');
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the supplier portal' }));

    expect(screen.getByText('at:/purchasing/supplier')).toBeInTheDocument();
  });

  it('#1817 TC1 goes to the home when the address names no order', () => {
    asSupplier();
    renderAt('/purchasing/supplier/orders');

    expect(screen.getByText('at:/purchasing/supplier')).toBeInTheDocument();
  });

  it('SUP-W03 TC4 a shipment Gate pass opens the gate-pass page for that shipment', async () => {
    asSupplier();
    renderAt('/purchasing/supplier');
    fireEvent.click(await screen.findByRole('button', { name: 'Gate pass for ER-00001' }));
    expect(
      screen.getByText(
        `at:/purchasing/supplier/gate-pass/${supplierPortalSampleIds.shipmentWithoutPass}`,
      ),
    ).toBeInTheDocument();
  });

  it('SUP-W03 TC4 the gate-pass page owns its frame and shows the Supplier portal crumb', async () => {
    asSupplier();
    renderAt(`/purchasing/supplier/gate-pass/${supplierPortalSampleIds.shipmentWithPass}`);
    expect(await screen.findByText('Supplier portal')).toBeInTheDocument();
    expect(screen.getByText('Gate pass GP-00001')).toBeInTheDocument();
  });

  it('SUP-W03 TC4 Cancel on the packing-list page returns to the home', async () => {
    asSupplier();
    renderAt('/purchasing/supplier/packing-list');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('at:/purchasing/supplier')).toBeInTheDocument();
  });

  it.each([
    ['SUP-W03 TC4 the home', '/purchasing/supplier'],
    [
      '#1817 TC2 an order',
      `/purchasing/supplier/orders/${supplierPortalSampleIds.orderPartlyReceived}`,
    ],
  ])('%s is closed to staff, who have no supplier', async (_case, path) => {
    session.menu = {
      activeBranchId: null,
      branches: [],
      menus: [{ module: 'purchasing', menu: 'supplier-portal', actions: ['view'] }],
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1', party: null },
    };
    renderAt(path);
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });
});
