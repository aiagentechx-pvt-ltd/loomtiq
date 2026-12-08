import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import PutAwayPage from './put-away-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => new MemoryInventoryReadApi(),
  listLocations: vi.fn(),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const saveRight = { module: 'inventory', menu: 'put-away', actions: ['save'] };
const storageLocation: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'S-01',
  name: 'S-01',
  type: 'storage',
  path: 'S-01',
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  session.grants = [];
});

function renderPage() {
  vi.mocked(listLocations).mockResolvedValue({ rows: [storageLocation] });
  render(
    <UiKitProvider timeZone="UTC">
      <PutAwayPage />
    </UiKitProvider>,
  );
}

describe('put-away page', () => {
  it('#80 TC1 opens for the put-away save right, with storage locations to choose from', async () => {
    session.grants = [saveRight];
    renderPage();

    expect(await screen.findByRole('combobox', { name: 'Storage location' })).toBeInTheDocument();
    expect(listLocations).toHaveBeenCalledWith(fetch, { type: 'storage' });
  });

  it('#80 TC1 denies access without the put-away save right', async () => {
    session.grants = [{ module: 'inventory', menu: 'stock', actions: ['view'] }];
    renderPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalledWith(fetch, { type: 'storage' });
  });

  it('#80 TC1 shows the Putaway link under Warehouse · GRN only with the right', () => {
    expect(navigationLabels([saveRight])).toEqual(['Warehouse · GRN / Putaway']);
    expect(navigationLabels([])).toEqual([]);
  });
});
