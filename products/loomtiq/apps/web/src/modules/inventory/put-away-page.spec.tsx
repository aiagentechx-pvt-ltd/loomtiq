import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import type { HandlingUnitApi } from '@loomtiq/inventory/ui';
import { listLocations, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { webRoutes } from '../registry';
import { sessionGrants } from '../../test/session-grants';
import { navigationLabels } from '../../test/nav-labels';
import PutAwayPage from './put-away-page';

const screenProps = vi.hoisted(() => ({ seen: [] as Record<string, unknown>[] }));
const unitApi = vi.hoisted(() => ({ putAwayUnits: () => Promise.reject(new Error('not used')) }));
const handlingUnitApi = vi.hoisted(() => vi.fn());

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@loomtiq/inventory/ui')>();
  return {
    ...actual,
    httpInventoryReadApi: () => new MemoryInventoryReadApi(),
    httpHandlingUnitApi: handlingUnitApi,
    PutAwayScreen: (props: Parameters<typeof actual.PutAwayScreen>[0]) => {
      screenProps.seen.push({ ...props });
      return actual.PutAwayScreen(props);
    },
    listLocations: vi.fn(),
  };
});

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
  screenProps.seen = [];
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
  handlingUnitApi.mockImplementation((): Pick<HandlingUnitApi, 'putAwayUnits'> => unitApi);
  vi.mocked(listLocations).mockResolvedValue({ rows: [storageLocation], nextPageToken: null });
  render(
    <UiKitProvider timeZone="UTC">
      <PutAwayPage />
    </UiKitProvider>,
  );
}

describe('put-away page', () => {
  it('#720 TC1 gives the screen the unit commands from the handling-unit client and the save right', async () => {
    sessionGrants.grants = [saveRight];
    renderPage();
    await openFirstPicker();

    expect(screenProps.seen[0]).toMatchObject({ unitCommands: unitApi, canSave: true });
    expect(handlingUnitApi).toHaveBeenCalledTimes(1);
  });

  it('#720 TC3 the put-away route owns its frame', () => {
    expect(webRoutes.find((item) => item.path === 'inventory/put-away')?.ownsFrame).toBe(true);
  });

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

  it('#80 TC1 #720 TC2 denies AUTH-005 without the put-away save right and never builds the screen', async () => {
    sessionGrants.grants = [{ module: 'inventory', menu: 'stock', actions: ['view'] }];
    renderPage();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(listLocations).not.toHaveBeenCalled();
    expect(screenProps.seen).toHaveLength(0);
  });

  it('#80 TC1 shows the Putaway link under Warehouse · GRN only with the right', () => {
    expect(navigationLabels([saveRight])).toEqual(['Warehouse · GRN / Putaway']);
    expect(navigationLabels([])).toEqual([]);
  });
});
