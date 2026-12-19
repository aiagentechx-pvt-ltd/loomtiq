import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations, MemoryMaterialRequestApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import { navigationLabels } from '../../test/nav-labels';
import RaiseMaterialRequestPage from './raise-material-request-page';

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpMaterialRequestApi: () => new MemoryMaterialRequestApi(),
  listLocations: vi.fn(),
}));

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

const saveRight = { module: 'inventory', menu: 'material-request', actions: ['save'] };
const productionPlace: LocationRow = {
  id: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'PRD-1',
  name: 'PRD-1',
  type: 'production',
  path: 'PRD-1',
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionGrants.grants = [];
});

function renderPage() {
  vi.mocked(listLocations).mockResolvedValue({ rows: [productionPlace], nextPageToken: null });
  render(
    <UiKitProvider timeZone="UTC">
      <RaiseMaterialRequestPage />
    </UiKitProvider>,
  );
}

describe('raise material request page', () => {
  it('PICK-09 TC4 opens for the material request save right, with one page of 500 production places', async () => {
    sessionGrants.grants = [saveRight];
    renderPage();

    expect(await screen.findByRole('combobox', { name: /Production place/ })).toBeInTheDocument();
    expect(listLocations).toHaveBeenCalledWith(fetch, { type: 'production', pageSize: 500 });
  });

  it('INS-T10 TC1 denies access without the material request save right', async () => {
    sessionGrants.grants = [{ module: 'inventory', menu: 'stock', actions: ['view'] }];
    renderPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
  });

  it('INS-T10 TC1 denies access to a user who may only view material requests', async () => {
    sessionGrants.grants = [{ module: 'inventory', menu: 'material-request', actions: ['view'] }];
    renderPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
  });

  it('INS-T10 TC1 shows the Raise material request link under Inventory only with the right', () => {
    expect(navigationLabels([saveRight])).toContain('Inventory / Raise material request');
    expect(navigationLabels([])).toEqual([]);
  });
});
