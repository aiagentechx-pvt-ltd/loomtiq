import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryInventoryReadApi,
  movementSampleIds,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import MovementPage from './movement-page';
import MovementsPage from './movements-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);
const store = vi.hoisted((): { api: InventoryReadApi | null } => ({ api: null }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => store.api,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const ledgerRight = { module: 'inventory', menu: 'ledger', actions: ['view'] };

afterEach(() => {
  cleanup();
  session.grants = [];
  store.api = null;
});

function renderAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/inventory/movements" element={<MovementsPage />} />
          <Route path="/inventory/movement/*" element={<MovementPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('movement pages', () => {
  it('INV-MV07 TC1 the movement routes need the ledger permission', async () => {
    expect(navigationLabels([ledgerRight])).toEqual(['Inventory / Movements']);
    expect(navigationLabels([])).toEqual([]);

    store.api = new MemoryInventoryReadApi();
    renderAt('/inventory/movements');
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();

    cleanup();
    renderAt(`/inventory/movement/${movementSampleIds.receipt}`);
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();

    cleanup();
    session.grants = [ledgerRight];
    renderAt('/inventory/movements');
    expect(await screen.findByRole('table', { name: 'Stock movements' })).toBeInTheDocument();

    cleanup();
    renderAt(`/inventory/movement/${movementSampleIds.receipt}`);
    expect(await screen.findByRole('region', { name: 'Stock movement' })).toBeInTheDocument();
  });

  it('INV-MV07 TC4 the movement page links back to the movements list from its crumbs', async () => {
    session.grants = [ledgerRight];
    store.api = new MemoryInventoryReadApi();
    renderAt(`/inventory/movement/${movementSampleIds.receipt}`);

    const crumbs = await screen.findByRole('navigation', { name: /breadcrumb/i });
    expect(within(crumbs).getByText('Inventory')).toBeInTheDocument();
    expect(within(crumbs).getByRole('link', { name: 'Stock movements' })).toHaveAttribute(
      'href',
      '/inventory/movements',
    );
    expect(within(crumbs).getByText('Stock movement')).toHaveAttribute('aria-current', 'page');
  });
});
