import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import { navigationLabels } from '../../test/nav-labels';
import PutAwayPage from './put-away-page';

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => new MemoryInventoryReadApi(),
  listLocations: vi.fn(),
}));

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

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
  sessionGrants.grants = [];
});

/** Opens the picker of the first row that can be changed and returns its place box. */
async function openFirstPicker() {
  const [change] = await screen.findAllByRole('button', { name: /^Change the place of/ });
  if (change === undefined) {
    throw new Error('The queue has no row to change.');
  }
  fireEvent.click(change);
  return screen.findByRole('combobox', { name: /^Storage location for/ });
}

function renderPage() {
  vi.mocked(listLocations).mockResolvedValue({ rows: [storageLocation], nextPageToken: null });
  render(
    <UiKitProvider timeZone="UTC">
      <PutAwayPage />
    </UiKitProvider>,
  );
}

describe('put-away page', () => {
  it('#80 TC1 opens for the put-away save right, with storage locations to choose from in each row picker', async () => {
    sessionGrants.grants = [saveRight];
    renderPage();

    expect(await openFirstPicker()).toBeInTheDocument();
    expect(listLocations).toHaveBeenCalledWith(fetch, {
      type: 'storage',
      search: undefined,
      pageSize: 50,
      pageToken: undefined,
    });
  });

  it('PICK-09 TC1 put-away asks for a page of storage places and sends the search', async () => {
    sessionGrants.grants = [saveRight];
    renderPage();
    const box = await openFirstPicker();

    fireEvent.mouseDown(box);
    fireEvent.change(box, { target: { value: 'S-0' } });

    await waitFor(() => {
      expect(listLocations).toHaveBeenCalledWith(fetch, {
        type: 'storage',
        search: 'S-0',
        pageSize: 50,
        pageToken: undefined,
      });
    });
  });

  it('#80 TC1 denies access without the put-away save right', async () => {
    sessionGrants.grants = [{ module: 'inventory', menu: 'stock', actions: ['view'] }];
    renderPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
  });

  it('#80 TC1 shows the Putaway link under Warehouse · GRN only with the right', () => {
    expect(navigationLabels([saveRight])).toEqual(['Warehouse · GRN / Putaway']);
    expect(navigationLabels([])).toEqual([]);
  });
});
