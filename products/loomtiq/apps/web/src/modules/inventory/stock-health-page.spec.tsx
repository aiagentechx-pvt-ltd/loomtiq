import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryInventoryMeasuresApi, type InventoryMeasuresApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { menuResponse, navigationLabels } from '../../test/nav-labels';
import { webRoutes } from '../registry';
import StockHealthPage from './stock-health-page';

const session = vi.hoisted((): { menu: MenuResponse | null } => ({ menu: null }));
const store = vi.hoisted((): { api: InventoryMeasuresApi | null } => ({ api: null }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryMeasuresApi: () => store.api,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: session.menu }),
}));

const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const stockCountRight = { module: 'inventory', menu: 'stock-count', actions: ['view'] };

let api: MemoryInventoryMeasuresApi;

beforeEach(() => {
  api = new MemoryInventoryMeasuresApi();
  store.api = api;
  session.menu = menuResponse([stockRight, stockCountRight]);
});

afterEach(cleanup);

function OpenedAddress() {
  const { search } = useLocation();
  return <output aria-label="Address">{search}</output>;
}

function renderAt(address: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[address]}>
        <StockHealthPage />
        <OpenedAddress />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

const daysChoice = () => screen.findByRole('combobox', { name: 'Days without a movement' });

describe('stock health page', () => {
  it('#1790 TC1 a link with days opens the page on them', async () => {
    const idleStock = vi.spyOn(api, 'idleStock');

    renderAt('/inventory/stock-health?days=180');

    expect(await screen.findByText('No movement 180 days')).toBeInTheDocument();
    expect(idleStock).toHaveBeenCalledExactlyOnceWith({ days: 180 });
  });

  it('#1790 TC1 the days that are chosen go into the address, beside what it holds', async () => {
    renderAt('/inventory/stock-health?from=home');

    await userEvent.click(await daysChoice());
    await userEvent.click(await screen.findByTitle('180 days or longer'));

    expect(screen.getByLabelText('Address')).toHaveTextContent('?from=home&days=180');
    expect(await screen.findByText('No movement 180 days')).toBeInTheDocument();
  });

  it.each(['', '?days=', '?days=soon', '?days=0', '?days=1.5'])(
    '#1790 TC1 the address "%s" names no days, so the first choice of the edition is shown',
    async (search) => {
      const idleStock = vi.spyOn(api, 'idleStock');

      renderAt(`/inventory/stock-health${search}`);

      expect(await screen.findByText('No movement 90 days')).toBeInTheDocument();
      expect(idleStock).toHaveBeenCalledExactlyOnceWith({ days: undefined });
    },
  );

  it('#1790 TC1 trying again after days that are offered no more takes them out of the address', async () => {
    vi.spyOn(api, 'idleStock').mockRejectedValueOnce(new Error('not offered'));
    renderAt('/inventory/stock-health?days=7');

    await userEvent.click((await screen.findAllByRole('button', { name: 'Try again' }))[0]);

    expect(await screen.findByText('No movement 90 days')).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toBeEmptyDOMElement();
  });

  it('#1790 TC2 a person who may not see stock is refused, and nothing is read', async () => {
    const stockAge = vi.spyOn(api, 'stockAge');
    session.menu = menuResponse([stockCountRight]);

    renderAt('/inventory/stock-health');

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(stockAge).not.toHaveBeenCalled();
  });

  it('#1790 TC2 the menu has the page only for a person who may see stock', () => {
    expect(navigationLabels([stockRight])).toContain('Inventory / Stock health');
    expect(navigationLabels([stockCountRight])).not.toContain('Inventory / Stock health');
    const route = webRoutes.find(({ path }) => path === 'inventory/stock-health');
    expect(route?.ownsFrame).toBe(true);
  });

  it('#1790 TC2 the count accuracy needs the right to see stock counts', async () => {
    const countAccuracy = vi.spyOn(api, 'countAccuracy');
    session.menu = menuResponse([stockRight]);

    renderAt('/inventory/stock-health');

    expect(await screen.findByText('No movement 90 days')).toBeInTheDocument();
    expect(screen.queryByText('Record accuracy (counts)')).toBeNull();
    expect(countAccuracy).not.toHaveBeenCalled();
  });
});
