import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import InboundPage from './inbound-page';
import PackageLabelsPage from './package-labels-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);

const memoryApi = vi.hoisted((): { current: MemoryPurchasingApi | null } => ({ current: null }));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => memoryApi.current,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

afterEach(() => {
  cleanup();
  session.grants = [];
  memoryApi.current = null;
});

const viewRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };

function LabelsPathProbe() {
  const params = useParams();
  return <p>{`labels:${params['*'] ?? ''}`}</p>;
}

describe('package labels page', () => {
  it('#74 TC1 opens with expected-receipt view and denies without it', async () => {
    memoryApi.current = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    session.grants = [{ module: 'purchasing', menu: 'goods-receipt', actions: ['save'] }];
    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={[`/purchasing/labels/${receivingSampleIds.expectedReceipt}`]}>
          <Routes>
            <Route path="/purchasing/labels/*" element={<PackageLabelsPage />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    cleanup();

    session.grants = [viewRight];
    memoryApi.current = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={[`/purchasing/labels/${receivingSampleIds.expectedReceipt}`]}>
          <Routes>
            <Route path="/purchasing/labels/*" element={<PackageLabelsPage />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );
    expect(
      await screen.findByRole('article', { name: 'PKG-0001' }, { timeout: 15_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/AUTH-005/)).toBeNull();
  });

  it('#74 TC2 Print labels on an inbound row opens the labels page for that receipt', async () => {
    session.grants = [viewRight];
    const read = new MemoryPurchasingReadApi();
    const board = await read.inboundBoard({ pageSize: 5 });
    const row = board.rows.find((item) => item.expectedReceiptId !== null);
    if (!row || row.expectedReceiptId === null || row.expectedReceiptNumber === null) {
      throw new Error('The sample has no expected receipt row.');
    }
    memoryApi.current = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    vi.spyOn(memoryApi.current, 'inboundBoard').mockResolvedValue({
      rows: [row],
      nextPageToken: null,
    });
    vi.spyOn(memoryApi.current, 'inboundSummary').mockResolvedValue({
      businessDate: '2026-12-09',
      expectedToday: 0,
      overdue: 0,
      unloading: 0,
      openGoodsReceipts: 0,
      openWithDiscrepancies: 0,
      unloadingAverageMinutes: null,
      activeTotal: 0,
      nextSevenDaysTotal: 0,
    });

    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/purchasing/inbound']}>
          <Routes>
            <Route path="/purchasing/inbound" element={<InboundPage />} />
            <Route path="/purchasing/labels/*" element={<LabelsPathProbe />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );

    const table = await screen.findByRole('table', { name: 'Inbound' });
    fireEvent.click(
      within(table).getByRole('button', {
        name: `Row actions ${row.expectedReceiptNumber}`,
      }),
    );
    fireEvent.click(await screen.findByText('Print labels'));

    expect(await screen.findByText(`labels:${row.expectedReceiptId}`)).toBeInTheDocument();
  });
});
