import { cleanup, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { productionOrderPaths, recipePaths, requestableItemPaths } from '@loomtiq/contracts';
import { MemoryProductionApi, sampleOrders, sampleRecipes } from '@loomtiq/production/ui';
import type { MenuResponse } from '../../session/menu';
import OrderPage from './order-page';
import OrdersPage from './orders-page';
import RecipePage from './recipe-page';
import RecipesPage from './recipes-page';
import { renderInKit } from './production-fixtures';

const session = vi.hoisted(() => ({ menu: null as MenuResponse | null }));

vi.mock('../../session/session', () => ({ useSession: () => session }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  session.menu = null;
});

const PLACES = '/v1/inventory/locations';
const UNITS = '/master-data/reference/lookups/units';
const unit = {
  id: '0199c1a0-6c30-7abc-8def-0000000000aa',
  code: 'KGM',
  name: 'Kilogram',
  standardCode: 'KGM',
  dimension: 'mass',
  decimals: 3,
};

/** Answers the reads of the pages as the server would, and keeps what was asked. */
async function stubServer() {
  const memory = new MemoryProductionApi(sampleRecipes, sampleOrders);
  const answers: Record<string, unknown> = {
    [recipePaths.list]: await memory.recipes({ pageSize: 50 }),
    [productionOrderPaths.list]: await memory.orders({ pageSize: 50 }),
    [requestableItemPaths.items]: { rows: [], nextPageToken: null },
    [PLACES]: { rows: [], nextPageToken: null },
    [UNITS]: { rows: [unit], total: 1 },
  };
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const [path = ''] = url.split('?');
    const found = answers[path];
    return Promise.resolve(
      found === undefined
        ? new Response('{}', { status: 404 })
        : new Response(JSON.stringify({ ['data']: found }), { status: 200 }),
    );
  });
  return asked;
}

const productionMenus = [
  { module: 'production', menu: 'recipe', actions: ['view', 'save'] },
  { module: 'production', menu: 'order', actions: ['view', 'save'] },
];
const itemSearch = { module: 'inventory', menu: 'stock', actions: ['view'] };

interface OpenedPage {
  path: string;
  /** The pattern the host registers the page under. */
  route: string;
  page: ReactElement;
  menus: MenuResponse['menus'];
}

function openPage({ path, route, page, menus }: OpenedPage) {
  session.menu = {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus,
    accessExpiresAt: null,
  };
  renderInKit(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={page} />
        <Route path="*" element={<p>another page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const lists = [
  { path: '/production/recipes', page: <RecipesPage />, newButton: 'New recipe' },
  { path: '/production/orders', page: <OrdersPage />, newButton: 'New order' },
];
const forms = [
  { path: '/production/recipes/new', page: <RecipePage />, title: 'New recipe' },
  { path: '/production/orders/new', page: <OrderPage />, title: 'New production order' },
].map((form) => ({ ...form, route: form.path.replace('new', '*') }));

describe('the pages of production', () => {
  it.each(lists)(
    '#1524 TC1 opens $path with its rows and a button for a new one',
    async ({ path, page, newButton }) => {
      await stubServer();
      openPage({ path, route: path, page, menus: [...productionMenus, itemSearch] });
      expect(await screen.findByRole('button', { name: newButton })).toBeInTheDocument();
      expect((await screen.findAllByText(/MIX-10/)).length).toBeGreaterThan(0);
    },
  );

  it.each(lists)(
    'offers no form from $path to a person who may not search the items',
    async ({ path, page, newButton }) => {
      await stubServer();
      openPage({ path, route: path, page, menus: productionMenus });
      await screen.findAllByText(/MIX-10/);
      expect(screen.queryByRole('button', { name: newButton })).not.toBeInTheDocument();
    },
  );

  it.each(forms)('#1524 TC1 opens the form at $path', async ({ path, route, page, title }) => {
    await stubServer();
    openPage({ path, route, page, menus: [...productionMenus, itemSearch] });
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('asks for the first items and places of an order without an empty search text', async () => {
    const asked = await stubServer();
    openPage({
      path: '/production/orders/new',
      route: '/production/orders/*',
      page: <OrderPage />,
      menus: [...productionMenus, itemSearch],
    });
    // The server refuses an empty search text.
    await waitFor(() => {
      expect(asked).toContain(requestableItemPaths.items);
      expect(asked.some((url) => url.startsWith(`${PLACES}?type=production`))).toBe(true);
    });
    expect(asked.filter((url) => /[?&]search=(&|$)/.test(url))).toEqual([]);
  });

  it.each(forms)(
    'shows no form at $path to a person who may not search the items',
    async ({ path, route, page }) => {
      await stubServer();
      openPage({ path, route, page, menus: productionMenus });
      expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    },
  );

  it.each([
    { path: '/production/recipes/unknown', page: <RecipePage />, words: /recipe was not found/ },
    { path: '/production/orders/unknown', page: <OrderPage />, words: /order was not found/ },
  ])('says that there is no record at $path', async ({ path, page, words }) => {
    await stubServer();
    openPage({ path, route: path.replace('unknown', '*'), page, menus: productionMenus });
    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});
