import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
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

/** What the address holds, and the browser's Back. */
function Address() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p>{`${pathname}${search}`}</p>
      <button type="button" onClick={() => void navigate(-1)}>
        Back
      </button>
    </>
  );
}

function renderAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/', path]} initialIndex={1}>
        <Address />
        <Routes>
          <Route path="/" element={null} />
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

function showMovements(path: string) {
  session.grants = [ledgerRight];
  store.api = new MemoryInventoryReadApi();
  renderAt(path);
}

describe('movements page filters', () => {
  it('#1830 TC1 reads the filters from the address', async () => {
    showMovements('/inventory/movements?movementType=receipt&date=2026-11-01');

    const table = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(table).getByText('RN-901')).toBeInTheDocument();
    expect(within(table).queryAllByText('Moved')).toEqual([]);
    expect(screen.getByRole('combobox', { name: 'Type' })).toBeInTheDocument();
    expect(screen.getByTitle('Received')).toBeInTheDocument();
    expect(screen.getByLabelText(/Date/)).toHaveValue('1 Nov 2026');
  });

  it('#1830 TC2 matches INV-Movements', async () => {
    showMovements('/inventory/movements');

    expect(await screen.findByRole('table', { name: 'Stock movements' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bin transfer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cycle count' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disposal' })).toBeDisabled();
  });

  it('#1830 TC3 leaves out a date the calendar does not have', async () => {
    showMovements('/inventory/movements?date=2026-02-30');

    const table = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(table).getByText('RN-901')).toBeInTheDocument();
    expect(screen.getByLabelText(/Date/)).toHaveValue('');
  });

  it('#1830 TC4 writes a chosen type to the address and adds no step for Back', async () => {
    showMovements('/inventory/movements');
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByTitle('Received'));
    expect(
      await screen.findByText('/inventory/movements?movementType=receipt'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('/')).toBeInTheDocument();
  });
});
