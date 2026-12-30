import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import PurchaseOrderPage from './purchase-order-page';
import PurchaseOrdersPage from './purchase-orders-page';

const grants = vi.hoisted((): { items: { module: string; menu: string; actions: string[] }[] } => ({
  items: [],
}));

let purchasingApi: MemoryPurchasingApi;

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => purchasingApi,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: grants.items } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

afterEach(() => {
  cleanup();
  grants.items = [];
});

const purchaseOrderView = {
  module: 'purchasing',
  menu: 'purchase-order',
  actions: ['view'],
};

function OrderPathProbe() {
  const params = useParams();
  return <p>{`order:${params['*'] ?? ''}`}</p>;
}

function renderListAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/purchasing/purchase-orders" element={<PurchaseOrdersPage />} />
          <Route path="/purchasing/purchase-orders/*" element={<OrderPathProbe />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

function renderDetailAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/purchasing/purchase-orders/*" element={<PurchaseOrderPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('purchase order pages', () => {
  it('#295 TC2 shows AccessDenied on list and detail without purchasing.purchase-order.view', async () => {
    purchasingApi = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    grants.items = [{ module: 'purchasing', menu: 'expected-receipt', actions: ['view'] }];

    renderListAt('/purchasing/purchase-orders');
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    cleanup();

    renderDetailAt(`/purchasing/purchase-orders/${receivingSampleIds.purchaseOrder}`);
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#295 opens the list with upload and sends a row to purchase-orders/<id>', async () => {
    grants.items = [purchaseOrderView];
    const read = new MemoryPurchasingReadApi();
    const page = await read.purchaseOrders({ pageSize: 5 });
    const numbered = page.rows.find((row) => row.number !== null);
    if (!numbered?.number) {
      throw new Error('The sample has no numbered order.');
    }
    purchasingApi = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    vi.spyOn(purchasingApi, 'purchaseOrders').mockResolvedValue({
      rows: [numbered],
      nextPageToken: null,
    });

    renderListAt('/purchasing/purchase-orders');

    const table = await screen.findByRole('table', { name: 'Purchase orders' });
    expect(screen.getByRole('button', { name: 'Upload purchase orders' })).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: numbered.number }));
    expect(await screen.findByText(`order:${numbered.id}`)).toBeInTheDocument();
  });

  it('#295 opens the detail with purchasing.purchase-order.view', async () => {
    grants.items = [purchaseOrderView];
    purchasingApi = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    renderDetailAt(`/purchasing/purchase-orders/${receivingSampleIds.purchaseOrder}`);
    expect(
      await screen.findByRole('heading', { name: /Purchase order ·/ }, { timeout: 15_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/AUTH-005/)).toBeNull();
  });

  it('#295 places Purchase orders in Warehouse · GRN with the view right', () => {
    expect(navigationLabels([purchaseOrderView])).toEqual(['Warehouse · GRN / Purchase orders']);
    expect(
      navigationLabels([
        { module: 'gate', menu: 'visit', actions: ['view'] },
        purchaseOrderView,
        { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
      ]),
    ).toEqual([
      'Overview / Executive MIS',
      'Warehouse · GRN / Gate entry',
      'Warehouse · GRN / Gate passes',
      'Warehouse · GRN / Purchase orders',
      'Warehouse · GRN / Inbound control tower',
    ]);
  });
});
