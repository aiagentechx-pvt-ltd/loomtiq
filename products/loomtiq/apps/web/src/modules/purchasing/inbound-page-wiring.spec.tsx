import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';
import { MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import {
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  packingListSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { webRoutes } from '../registry';
import InboundPage from './inbound-page';
import { chooseArrival, openUpload, uploadNamed } from './packing-list-fixtures';

const wiring = vi.hoisted(
  (): {
    purchasing: MemoryPurchasingReadApi | MemoryPurchasingApi | null;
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
  vi.restoreAllMocks();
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

  it('#751 TC2 a user with only the board right gets no gate read, no Gate in link and no-access tiles', async () => {
    wiring.grants = [viewRight];
    const row = await expectedStageRow();
    wiring.purchasing = new MemoryPurchasingReadApi([row]);

    renderInbound();

    expect(await screen.findByText(row.expectedReceiptNumber ?? '')).toBeInTheDocument();
    // At gate, Awaiting put-away and Posting issues.
    expect(screen.getAllByText('You do not have access to this figure')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /At gate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Awaiting put-away/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Gate in ${row.expectedReceiptNumber}` }),
    ).not.toBeInTheDocument();
    expect(wiring.onSite).not.toHaveBeenCalled();
  });

  it('#794 TC1 without gate.visit.view the At gate tile says no access and the gate is not read', async () => {
    wiring.grants = allRights.filter((right) => right.module !== 'gate');
    wiring.purchasing = new MemoryPurchasingReadApi();
    const queue = await new MemoryInventoryReadApi().putAwayQueue({
      bucket: 'released',
      pageSize: 1,
    });

    renderInbound();

    const putAwayTile = await screen.findByRole('button', { name: /Awaiting put-away/ });
    expect(await within(putAwayTile).findByText(String(queue.counts.released))).toBeInTheDocument();
    // The other one is the Posting issues tile: nobody here may read the connector.
    expect(screen.getAllByText('You do not have access to this figure')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /At gate/ })).not.toBeInTheDocument();
    expect(wiring.onSite).not.toHaveBeenCalled();
  });

  it('#794 TC2 without inventory.stock.view the put-away tile says no access and the queue is not read', async () => {
    wiring.grants = allRights.filter((right) => right.menu !== 'stock');
    wiring.onSite.mockResolvedValue({ rows: [], nextPageToken: null, total: gateInTotal });
    wiring.purchasing = new MemoryPurchasingReadApi();
    const putAwayQueue = vi.spyOn(MemoryInventoryReadApi.prototype, 'putAwayQueue');

    renderInbound();

    const gateTile = await screen.findByRole('button', { name: /At gate/ });
    expect(await within(gateTile).findByText(String(gateInTotal))).toBeInTheDocument();
    // The other one is the Posting issues tile: nobody here may read the connector.
    expect(screen.getAllByText('You do not have access to this figure')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Awaiting put-away/ })).not.toBeInTheDocument();
    expect(putAwayQueue).not.toHaveBeenCalled();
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

  it.each([
    { who: 'may void and enter', actions: ['view', 'save', 'edit', 'cancel'], buttons: 1 },
    { who: 'may not void', actions: ['view', 'save', 'edit'], buttons: 0 },
    { who: 'may not submit', actions: ['view', 'save', 'cancel'], buttons: 0 },
  ])(
    'PUR-T10g TC1 shows a person who $who $buttons Replace it buttons',
    async ({ actions, buttons }) => {
      wiring.grants = [{ module: 'purchasing', menu: 'expected-receipt', actions }];
      wiring.purchasing = new MemoryPurchasingApi({
        currentUserId: receivingSamplePeople.counter.id,
      });
      renderInbound();
      await openUpload();
      await chooseArrival('2026-12-10');
      await uploadNamed(packingListSampleFiles.liveReceipt);

      expect(await screen.findByText('This document is already on ER-0001.')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: 'Replace it' })).toHaveLength(buttons);
    },
  );

  it('#1192 TC1 offers no upload to a person who may not enter expected receipts', async () => {
    wiring.grants = [viewRight];
    wiring.purchasing = new MemoryPurchasingReadApi();
    renderInbound();

    await screen.findByRole('table', { name: 'Inbound' });
    expect(
      screen.queryByRole('button', { name: 'Upload packing list (Excel)' }),
    ).not.toBeInTheDocument();
  });
});
