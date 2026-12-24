import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  listLocations,
  MemoryStockCountApi,
  stockCountSample,
  stockCountSampleId,
  type StockCountApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import StockCountPage from './stock-count-page';
import StockCountsPage from './stock-counts-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);
const store = vi.hoisted((): { api: StockCountApi | null } => ({ api: null }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpStockCountApi: () => store.api,
  listLocations: vi.fn().mockResolvedValue({ rows: [], nextPageToken: null }),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const viewRight = { module: 'inventory', menu: 'stock-count', actions: ['view'] };
const saveRight = { module: 'inventory', menu: 'stock-count', actions: ['save'] };
const editRight = { module: 'inventory', menu: 'stock-count', actions: ['edit'] };
const approveRight = { module: 'inventory', menu: 'stock-count', actions: ['approve'] };
const cancelRight = { module: 'inventory', menu: 'stock-count', actions: ['cancel'] };

const counting = stockCountSample.counts[0];
const review = stockCountSample.counts[1];
const countingId = counting?.stockCountId ?? '';
const reviewId = review?.stockCountId ?? '';

afterEach(() => {
  cleanup();
  session.grants = [];
  store.api = null;
  vi.mocked(listLocations).mockClear();
});

function renderAt(path: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/inventory/counts" element={<StockCountsPage />} />
          <Route path="/inventory/count/*" element={<StockCountPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

async function countTable() {
  return screen.findByRole('table', { name: 'Count lines' });
}

describe('stock count pages', () => {
  it('CNT-T12 TC1 shows Stock counts in the menu with view only and hides Open count', async () => {
    // The Executive page shows the record accuracy to the same right.
    expect(navigationLabels([viewRight])).toEqual([
      'Overview / Executive MIS',
      'Inventory / Stock counts',
    ]);
    expect(navigationLabels([])).toEqual([]);

    store.api = new MemoryStockCountApi();
    session.grants = [viewRight];
    renderAt('/inventory/counts');

    expect(await screen.findByRole('table', { name: 'Stock counts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open count' })).toBeNull();
  });

  it('PICK-09 TC2 the counts page asks for one page of storage, staging and quality places', async () => {
    session.grants = [viewRight, saveRight];
    store.api = new MemoryStockCountApi();
    renderAt('/inventory/counts');
    await screen.findByRole('table', { name: 'Stock counts' });
    await userEvent.click(screen.getByRole('button', { name: 'Open count' }));

    await waitFor(() => {
      expect(listLocations).toHaveBeenCalledTimes(1);
    });
    expect(listLocations).toHaveBeenCalledWith(fetch, {
      type: 'storage,staging,quality',
      search: undefined,
      pageSize: 50,
      pageToken: undefined,
    });
  });

  it('CNT-T12 TC1 denies the counts list without the view right', async () => {
    store.api = new MemoryStockCountApi();
    renderAt('/inventory/counts');

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('CNT-T12 TC1 shows Open count only with save and navigates to the count page', async () => {
    session.grants = [viewRight, saveRight];
    store.api = new MemoryStockCountApi();
    renderAt('/inventory/counts');

    const table = await screen.findByRole('table', { name: 'Stock counts' });
    expect(screen.getByRole('button', { name: 'Open count' })).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: counting?.number ?? '' }));

    expect(await screen.findByRole('table', { name: 'Count lines' })).toBeInTheDocument();
  });

  it('CNT-T12 TC2 opens the count page with crumbs and permission-driven actions', async () => {
    session.grants = [viewRight, editRight, approveRight, cancelRight];
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${countingId}`);

    const crumbs = await screen.findByRole('navigation', { name: /breadcrumb/i });
    expect(await within(crumbs).findByText(counting?.number ?? '')).toBeInTheDocument();
    expect(within(crumbs).getByText('Stock counts')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Save/ })).toBeInTheDocument();

    cleanup();
    session.grants = [viewRight];
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${countingId}`);
    const table = await countTable();
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    const itemRow = within(table)
      .getAllByRole('row')
      .find((candidate) => candidate.textContent?.includes('item_a'));
    if (itemRow === undefined) {
      throw new Error('No count line holds item_a.');
    }
    expect(within(itemRow).queryByRole('textbox')).toBeNull();

    cleanup();
    session.grants = [viewRight];
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${reviewId}`);
    expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post count' })).toBeNull();

    cleanup();
    session.grants = [viewRight, approveRight];
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${reviewId}`);
    expect(await screen.findByRole('button', { name: 'Post count' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel count' })).toBeNull();

    cleanup();
    session.grants = [viewRight, approveRight, cancelRight];
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${reviewId}`);
    expect(await screen.findByRole('button', { name: 'Cancel count' })).toBeInTheDocument();
  });

  it('INV-MV07 TC3 links each posted movement to its encoded movement page', async () => {
    class TwoMovementsApi extends MemoryStockCountApi {
      override async review(stockCountId: string) {
        const review = await super.review(stockCountId);
        return { ...review, postedMovementIds: ['movement a', 'movement/b'] };
      }
    }
    session.grants = [viewRight, approveRight];
    store.api = new TwoMovementsApi();
    renderAt(`/inventory/count/${stockCountSampleId('count', 3)}`);

    const first = await screen.findByRole('link', { name: 'movement a' });
    expect(first.getAttribute('href')).toBe('/inventory/movement/movement%20a');
    const second = screen.getByRole('link', { name: 'movement/b' });
    expect(second.getAttribute('href')).toBe('/inventory/movement/movement%2Fb');
  });

  it('CNT-T12 TC2 denies the count page without the view right', async () => {
    store.api = new MemoryStockCountApi();
    renderAt(`/inventory/count/${stockCountSampleId('count', 1)}`);

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });
});
