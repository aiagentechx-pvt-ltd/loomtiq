import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';
import { MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { MemoryPurchasingReadApi } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { webRoutes } from '../registry';
import InboundPage from './inbound-page';

const wiring = vi.hoisted(
  (): {
    purchasing: MemoryPurchasingReadApi | null;
    onSite: Mock<GateApi['onSite']>;
    grants: MenuResponse['menus'];
  } => ({ purchasing: null, onSite: vi.fn<GateApi['onSite']>(), grants: [] }),
);

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => wiring.purchasing,
}));

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: (): Pick<GateApi, 'onSite'> => ({ onSite: wiring.onSite }),
}));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => new MemoryInventoryReadApi(),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: wiring.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const viewRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] } as const;
const allRights = [
  viewRight,
  { module: 'gate', menu: 'visit', actions: ['view'] },
  { module: 'inventory', menu: 'stock', actions: ['view'] },
  { module: 'inventory', menu: 'put-away', actions: ['save'] },
];
const gateInTotal = 7;

afterEach(() => {
  cleanup();
  wiring.onSite.mockReset();
  wiring.grants = [];
  wiring.purchasing = null;
});

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

async function openableRow(): Promise<InboundBoardRow> {
  const page = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 100 });
  const row = page.rows.find(
    (candidate) =>
      candidate.expectedReceiptId !== null &&
      candidate.goodsReceiptId === null &&
      (candidate.stage === 'unloading' || candidate.arrivedAt !== null),
  );
  if (!row?.expectedReceiptNumber || row.expectedReceiptId === null) {
    throw new Error('The sample has no arrived delivery without a goods receipt.');
  }
  return row;
}

async function expectedStageRow(): Promise<InboundBoardRow> {
  const page = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 100 });
  const row = page.rows.find((candidate) => candidate.stage === 'expected');
  if (!row?.expectedReceiptNumber || row.expectedReceiptId === null) {
    throw new Error('The sample has no expected receipt waiting at the gate.');
  }
  return row;
}

function renderInbound() {
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/purchasing/inbound']}>
        <Routes>
          <Route path="/purchasing/inbound" element={<InboundPage />} />
          <Route path="/purchasing/gate" element={<WhereAmI />} />
          <Route path="/inventory/put-away" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

describe('inbound page wiring', () => {
  it('#751 TC1 leaves the page title to the inbound screen, with no subtitle from the shell', () => {
    const route = webRoutes.find((candidate) => candidate.path === 'purchasing/inbound');

    expect(route?.ownsFrame).toBe(true);
    expect(route?.subtitleKey).toBeUndefined();
  });

  it('#751 TC2 shows AUTH-005 without the expected-receipt view right', async () => {
    wiring.grants = [{ module: 'purchasing', menu: 'goods-receipt', actions: ['save'] }];
    wiring.purchasing = new MemoryPurchasingReadApi();
    renderInbound();

    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
    expect(wiring.onSite).not.toHaveBeenCalled();
  });

  it('#751 TC3 Gate in opens the gate', async () => {
    wiring.grants = allRights;
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: gateInTotal });
    const row = await expectedStageRow();
    wiring.purchasing = new MemoryPurchasingReadApi([row]);

    renderInbound();
    await userEvent.click(
      await screen.findByRole('button', { name: `Gate in ${row.expectedReceiptNumber}` }),
    );

    expect((await screen.findByTestId('where')).textContent).toBe('/purchasing/gate');
  });

  it('#751 TC4/TC5 the At gate and Awaiting put-away tiles open their screens', async () => {
    wiring.grants = allRights;
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: gateInTotal });
    wiring.purchasing = new MemoryPurchasingReadApi();

    renderInbound();
    await userEvent.click(await screen.findByRole('button', { name: /At gate/ }));
    expect((await screen.findByTestId('where')).textContent).toBe('/purchasing/gate');
    cleanup();

    renderInbound();
    await userEvent.click(await screen.findByRole('button', { name: /Awaiting put-away/ }));
    expect((await screen.findByTestId('where')).textContent).toBe('/inventory/put-away');
  });

  it('#751 TC2 a user with only the board right gets no gate read, no Gate in link and plain tiles', async () => {
    wiring.grants = [viewRight];
    const row = await expectedStageRow();
    wiring.purchasing = new MemoryPurchasingReadApi([row]);

    renderInbound();

    expect(await screen.findByText(row.expectedReceiptNumber ?? '')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /At gate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Awaiting put-away/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Gate in ${row.expectedReceiptNumber}` }),
    ).not.toBeInTheDocument();
    expect(wiring.onSite).not.toHaveBeenCalled();
  });

  it('#751 TC3 sends an open row to its receiving route', async () => {
    wiring.grants = allRights;
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: gateInTotal });
    const row = await openableRow();
    wiring.purchasing = new MemoryPurchasingReadApi([row]);
    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/purchasing/inbound']}>
          <Routes>
            <Route path="/purchasing/inbound" element={<InboundPage />} />
            <Route path="/purchasing/receiving/*" element={<WhereAmI />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: `Open ${row.expectedReceiptNumber}` }),
    );

    expect((await screen.findByTestId('where')).textContent).toBe(
      `/purchasing/receiving/${row.expectedReceiptId}`,
    );
  });

  it('#751 TC4 shows the total of vehicles on site on the At gate tile from a page of one', async () => {
    wiring.grants = allRights;
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: gateInTotal });
    wiring.purchasing = new MemoryPurchasingReadApi();
    renderInbound();

    const tile = await screen.findByRole('button', { name: /At gate/ });
    expect(await within(tile).findByText(String(gateInTotal))).toBeInTheDocument();
    expect(wiring.onSite).toHaveBeenCalledWith({ pageSize: 1 });
  });

  it('#751 TC5 shows the released count of the put-away queue on the Awaiting put-away tile', async () => {
    wiring.grants = allRights;
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: 0 });
    wiring.purchasing = new MemoryPurchasingReadApi();
    const queue = await new MemoryInventoryReadApi().putAwayQueue({
      bucket: 'released',
      pageSize: 1,
    });
    renderInbound();

    const tile = await screen.findByRole('button', { name: /Awaiting put-away/ });
    expect(await within(tile).findByText(String(queue.counts.released))).toBeInTheDocument();
  });
});
