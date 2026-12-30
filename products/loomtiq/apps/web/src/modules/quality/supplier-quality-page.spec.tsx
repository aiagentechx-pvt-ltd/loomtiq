import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemorySupplierQualityApi, type SupplierQualityApi } from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { menuResponse, navigationLabels } from '../../test/nav-labels';
import { webRoutes } from '../registry';
import SupplierQualityPage from './supplier-quality-page';

const session = vi.hoisted((): { menu: MenuResponse | null } => ({ menu: null }));
const store = vi.hoisted((): { api: SupplierQualityApi | null } => ({ api: null }));

vi.mock('@loomtiq/quality/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/quality/ui')>()),
  httpSupplierQualityApi: () => store.api,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: session.menu }),
}));

const LAUREL_ID = '0199b2a0-7c31-7abc-8def-060000000003';
const requestRight = { module: 'quality', menu: 'request', actions: ['view'] };
const inspectionRight = { module: 'quality', menu: 'inspection', actions: ['view'] };

let api: MemorySupplierQualityApi;

beforeEach(() => {
  api = new MemorySupplierQualityApi();
  store.api = api;
  session.menu = menuResponse([requestRight]);
});

afterEach(cleanup);

function OpenedAddress() {
  const { search } = useLocation();
  return <output aria-label="Address">{search}</output>;
}

function renderAt(search: string) {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[`/quality/suppliers${search}`]}>
        <SupplierQualityPage />
        <OpenedAddress />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('supplier quality page', () => {
  it('#1806 TC1 keeps the filters in the address', async () => {
    const qualityTrend = vi.spyOn(api, 'qualityTrend');

    renderAt(`?months=6&supplier=${LAUREL_ID}`);

    expect(await screen.findByText('25 of 31 decided lots')).toBeInTheDocument();
    expect(screen.getByText('Last 6 months')).toBeInTheDocument();
    expect(qualityTrend).toHaveBeenCalledExactlyOnceWith({ months: 6, supplierId: LAUREL_ID });
  });

  it('#1806 TC1 a supplier typed in capitals is the same supplier', async () => {
    const qualityTrend = vi.spyOn(api, 'qualityTrend');

    renderAt(`?supplier=${LAUREL_ID.toUpperCase()}`);

    expect(await screen.findByText('25 of 31 decided lots')).toBeInTheDocument();
    expect(qualityTrend).toHaveBeenCalledExactlyOnceWith({ months: 3, supplierId: LAUREL_ID });
  });

  it('#1806 TC1 the filters that are chosen go into the address, beside what it holds', async () => {
    renderAt('?from=home');

    await userEvent.click(await screen.findByRole('button', { name: 'Laurel' }));
    expect(screen.getByLabelText('Address')).toHaveTextContent(`?from=home&supplier=${LAUREL_ID}`);

    await userEvent.click(screen.getByRole('button', { name: 'Laurel' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByTitle('This month'));
    expect(screen.getByLabelText('Address')).toHaveTextContent('?from=home&months=1');
  });

  it.each(['', '?months=&supplier=', '?months=2&supplier=laurel', '?months=soon'])(
    '#1806 TC1 the address "%s" chooses nothing, so three months of every supplier are shown',
    async (search) => {
      const qualityTrend = vi.spyOn(api, 'qualityTrend');

      renderAt(search);

      expect(await screen.findByText('86 of 95 decided lots')).toBeInTheDocument();
      expect(qualityTrend).toHaveBeenCalledExactlyOnceWith({ months: 3, supplierId: undefined });
    },
  );

  it('#1806 TC2 needs the permission', async () => {
    const supplierQuality = vi.spyOn(api, 'supplierQuality');
    session.menu = menuResponse([inspectionRight]);

    renderAt('');

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(supplierQuality).not.toHaveBeenCalled();
  });

  it('#1806 TC2 the menu has the page only for a person who may see inspection requests', () => {
    expect(navigationLabels([requestRight])).toContain('Inspection / Supplier quality');
    expect(navigationLabels([inspectionRight])).not.toContain('Inspection / Supplier quality');
  });

  it('#1806 the page draws its own frame', () => {
    expect(webRoutes.find(({ path }) => path === 'quality/suppliers')?.ownsFrame).toBe(true);
  });
});
