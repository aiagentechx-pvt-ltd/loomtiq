import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { createMemoryRouter, MemoryRouter, Route, Routes } from 'react-router';
import {
  allocationBoardPaths,
  inventoryReadPaths,
  purchasingCommandPaths,
  purchasingReadPaths,
  qualityCommandPaths,
  qualityReadPaths,
  stockCountListQuerySchema,
  stockCountPaths,
  type GoodsReceiptDetail,
  type InboundBoardRow,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  MemoryMaterialRequestApi,
  MemoryStockCountApi,
} from '@loomtiq/inventory/ui';
import {
  MemoryPurchasingApi,
  purchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { MemoryQualityReadApi, readyRequestSample } from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { App } from '../App';
import type { MenuResponse } from '../session/menu';
import { queryClient } from '../session/query-client';
import { buildRoutes } from './routes';
import { webRoutes, type WebRoute } from './registry';
import HomePage from './inventory/home-page';
import StockPage from './inventory/stock-page';
import InboundPage from './purchasing/inbound-page';
import ReceivingPage from './purchasing/receiving-page';
import DispositionPage from './quality/disposition-page';
import WorklistPage from './quality/worklist-page';
import { utcWorkingContext } from '../test/working-context';

const sessionState = vi.hoisted(() => {
  function stubSession(menu: MenuResponse) {
    return {
      status: 'ready' as const,
      signedOutReason: null,
      menu,
      locked: false,
      idle: null,
      stay: async () => ({ ok: true as const }),
      unlock: async () => ({ ok: true as const }),
      switchFailure: null,
      dirty: false,
      setDirty: () => undefined,
      saveDirty: undefined,
      setOrganisationName: () => undefined,
      switchBranch: async () => undefined,
      switching: false,
      switched: null,
      goneBranchIds: [] as const,
      chooser: null,
      chooseBranch: async () => undefined,
      noBranch: null,
      requestBranchAccess: async () => undefined,
      checkBranchAccess: async () => undefined,
      openAssignedBranch: async () => undefined,
      clearForSignOut: () => undefined,
    };
  }
  return {
    menu: null as MenuResponse | null,
    stubSession,
  };
});

vi.mock('../session/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../session/session')>();
  return {
    ...actual,
    useSession: () => {
      if (sessionState.menu === null) {
        return actual.useSession();
      }
      return sessionState.stubSession(sessionState.menu);
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  queryClient.clear();
  sessionState.menu = null;
  localStorage.clear();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function envelope(payload: unknown, status = 200): Response {
  return json({ ['data']: payload }, status);
}

async function postDraft(args: {
  memory: MemoryPurchasingApi;
  body: string;
  draftBox: { current: GoodsReceiptDetail | null };
}): Promise<Response> {
  const command = JSON.parse(args.body) as SaveGoodsReceiptDraftInput;
  const saved = await args.memory.saveGoodsReceiptDraft(command);
  if (!saved.ok) {
    return json(saved.failure, 400);
  }
  args.draftBox.current = await args.memory.goodsReceipt(saved.receipt.goodsReceiptId);
  return envelope(saved.receipt);
}

async function postConfirm(args: {
  memory: MemoryPurchasingApi;
  path: string;
  body: string;
  draftBox: { current: GoodsReceiptDetail | null };
}): Promise<Response> {
  expect(args.path).toBe(
    purchasingCommandPaths.confirmGoodsReceipt.replace(
      '{goodsReceiptId}',
      encodeURIComponent(args.draftBox.current?.id ?? ''),
    ),
  );
  const confirmed = await args.memory.confirmGoodsReceipt(JSON.parse(args.body));
  if (!confirmed.ok) {
    return json(confirmed.failure, 400);
  }
  args.draftBox.current = await args.memory.goodsReceipt(confirmed.receipt.goodsReceiptId);
  return envelope(confirmed.receipt);
}

async function answerReceivingFetch(args: {
  url: RequestInfo | URL;
  init?: RequestInit;
  memory: MemoryPurchasingApi;
  expectedReceipt: (typeof purchasingReceivingSample)['expectedReceipt'];
  purchaseOrder: (typeof purchasingReceivingSample)['purchaseOrder'];
  draftBox: { current: GoodsReceiptDetail | null };
}): Promise<Response> {
  const path = String(args.url);
  const method = (args.init?.method ?? 'GET').toUpperCase();
  const body = String(args.init?.body ?? '{}');
  if (path.startsWith(inventoryReadPaths.locations)) {
    return envelope({ rows: locationRows, nextPageToken: null });
  }
  if (path.includes(`/expected-receipts/${receivingSampleIds.expectedReceipt}`)) {
    return envelope(args.expectedReceipt);
  }
  if (path.includes(`/purchase-orders/${receivingSampleIds.purchaseOrder}`)) {
    return envelope(args.purchaseOrder);
  }
  if (method === 'POST' && path === purchasingCommandPaths.goodsReceiptDraft) {
    return postDraft({ memory: args.memory, body, draftBox: args.draftBox });
  }
  if (method === 'POST' && path.includes('/confirm')) {
    return postConfirm({ memory: args.memory, path, body, draftBox: args.draftBox });
  }
  if (path.includes('/goods-receipts/') && method === 'GET') {
    const id = path.split('/goods-receipts/')[1]?.split('/')[0] ?? '';
    const receipt =
      args.draftBox.current?.id === id ? args.draftBox.current : await args.memory.goodsReceipt(id);
    return receipt ? envelope(receipt) : json({}, 404);
  }
  return json({ code: 'missing' }, 404);
}

function menuWith(grants: MenuResponse['menus'], displayName?: string): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1', displayName },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a'],
    menus: grants,
    accessExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
}

const sliceGrants: MenuResponse['menus'] = [
  { module: 'inventory', menu: 'stock', actions: ['view'] },
  { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
  { module: 'purchasing', menu: 'goods-receipt', actions: ['save'] },
  { module: 'quality', menu: 'request', actions: ['view'] },
  { module: 'quality', menu: 'disposition', actions: ['save'] },
];

const workGrants: MenuResponse['menus'] = [
  ...sliceGrants,
  { module: 'inventory', menu: 'put-away', actions: ['save'] },
  { module: 'inventory', menu: 'material-request', actions: ['view'] },
  { module: 'inventory', menu: 'stock-count', actions: ['view'] },
];

/** The requests the fetch stub saw for a path, whatever the query. */
function requestsTo(fetchImpl: ReturnType<typeof vi.fn>, path: string): readonly string[] {
  return fetchImpl.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith(path));
}

const locationRows = [
  {
    id: receivingSampleIds.location,
    code: 'DOCK-01',
    name: 'Dock 1',
    type: 'quality',
    path: 'Dock 1',
  },
  {
    id: receivingSampleIds.otherLocation,
    code: 'BIN-01',
    name: 'Bin 1',
    type: 'storage',
    path: 'Bin 1',
  },
];

function renderPage(path: string, element: ReactElement) {
  return render(
    <QueryClientProvider client={queryClient}>
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/inventory/stock" element={element} />
            <Route path="/inventory/home" element={element} />
            <Route path="/purchasing/inbound" element={element} />
            <Route path="/purchasing/receiving/*" element={element} />
            <Route path="/quality/worklist" element={element} />
            <Route path="/quality/requests/*" element={element} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>
    </QueryClientProvider>,
  );
}

const activeSession = {
  state: 'active',
  idleLimitSeconds: 300,
  warnAtSeconds: 240,
  absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
  keepSignedIn: false,
};

function installShellFetch(menu: MenuResponse) {
  return vi.fn(async (url: RequestInfo | URL) => {
    const path = String(url);
    if (path.endsWith('/auth/refresh')) {
      return json({ accessExpiresAt: menu.accessExpiresAt });
    }
    if (path.endsWith('/auth/menu')) {
      return json(menu);
    }
    if (path.endsWith('/auth/session')) {
      return envelope(activeSession);
    }
    if (path.endsWith('/auth/context')) {
      return envelope(utcWorkingContext);
    }
    if (path.endsWith('/auth/session/activity')) {
      return new Response(null, { status: 204 });
    }
    return json({ code: 'AUTH-001' }, 401);
  });
}

function renderAt(path: string, routes: readonly WebRoute[]) {
  const router = createMemoryRouter(buildRoutes(routes), { initialEntries: [path] });
  return render(<App router={router} />);
}

/** Opens the stock page at a path and returns the stock list requests it made. */
async function openStockPage(path: string) {
  sessionState.menu = menuWith(sliceGrants);
  const sample = new MemoryInventoryReadApi();
  const labels = await sample.stockStateLabels();
  const stock = await sample.stock({ pageSize: 2 });
  const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
    const requested = String(url);
    if (requested.startsWith(inventoryReadPaths.stockStateLabels)) {
      return envelope(labels);
    }
    if (requested.startsWith(inventoryReadPaths.stock)) {
      return envelope(stock);
    }
    return json({ code: 'missing' }, 404);
  });
  vi.stubGlobal('fetch', fetchImpl);
  renderPage(path, <StockPage />);
  await screen.findByRole('table', { name: 'Stock' });
  return fetchImpl.mock.calls
    .map(([url]) => String(url))
    .filter(
      (url) =>
        url.startsWith(inventoryReadPaths.stock) &&
        !url.startsWith(inventoryReadPaths.stockStateLabels),
    );
}

/**
 * Answers the inventory reads the home and stock pages make from the sample, and leaves the
 * session, menu and other shell reads to the shell stub. The labels path comes before the stock
 * path because it starts with it.
 */
async function inventoryPagesFetch(menu: MenuResponse) {
  const sample = new MemoryInventoryReadApi();
  const counts = new MemoryStockCountApi();
  const answers: readonly (readonly [string, unknown])[] = [
    [inventoryReadPaths.stockStateLabels, await sample.stockStateLabels()],
    [inventoryReadPaths.stockSummary, await sample.stockSummary({})],
    [
      inventoryReadPaths.putAwayQueue,
      await sample.putAwayQueue({ bucket: 'released', pageSize: 20 }),
    ],
    [
      allocationBoardPaths.summary,
      await new MemoryMaterialRequestApi().boardSummary('next_7_days'),
    ],
    [inventoryReadPaths.stock, await sample.stock({ pageSize: 2 })],
  ];
  const shellFetch = installShellFetch(menu);
  return vi.fn(async (url: RequestInfo | URL) => {
    const requested = new URL(String(url), 'http://localhost');
    if (requested.pathname === stockCountPaths.counts) {
      const query = stockCountListQuerySchema.parse(Object.fromEntries(requested.searchParams));
      return envelope(await counts.counts(query));
    }
    const answer = answers.find(([path]) => String(url).startsWith(path));
    return answer === undefined ? shellFetch(url) : envelope(answer[1]);
  });
}

describe('HOST-3 slice pages', () => {
  it('HOST-3 TC2 renders stock and home from the contract paths', async () => {
    sessionState.menu = menuWith(sliceGrants);
    const sample = new MemoryInventoryReadApi();
    const stock = await sample.stock({ pageSize: 2 });
    const summary = await sample.stockSummary({});
    const labels = await sample.stockStateLabels();
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.startsWith(inventoryReadPaths.stockStateLabels)) {
        return envelope(labels);
      }
      if (path.startsWith(inventoryReadPaths.stockSummary)) {
        return envelope(summary);
      }
      if (path.startsWith(inventoryReadPaths.stock)) {
        return envelope(stock);
      }
      return json({ code: 'missing' }, 404);
    });
    vi.stubGlobal('fetch', fetchImpl);

    renderPage('/inventory/stock', <StockPage />);
    expect(await screen.findByRole('table', { name: 'Stock' })).toBeInTheDocument();
    expect(
      fetchImpl.mock.calls.some(([url]) => String(url).startsWith(inventoryReadPaths.stock)),
    ).toBe(true);
    cleanup();

    renderPage('/inventory/home', <HomePage />);
    expect(await screen.findByRole('button', { name: /Available/ })).toBeTruthy();
    expect(
      fetchImpl.mock.calls.some(([url]) => String(url).startsWith(inventoryReadPaths.stockSummary)),
    ).toBe(true);
    expect(
      fetchImpl.mock.calls.some(([url]) =>
        String(url).startsWith(inventoryReadPaths.stockStateLabels),
      ),
    ).toBe(true);
  });

  it('INV-W1 TC2 TC3 the routed home greets the person by name, and home and stock each show one h1 and one crumb trail', async () => {
    const menu = menuWith(sliceGrants, 'Sam Lee');
    sessionState.menu = menu;
    vi.stubGlobal('fetch', await inventoryPagesFetch(menu));

    renderAt('/inventory/home', webRoutes);
    expect(await screen.findByRole('heading', { level: 1, name: /Sam Lee/ })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('navigation', { name: /breadcrumb/i })).toHaveLength(1);
    cleanup();

    renderAt('/inventory/stock', webRoutes);
    await screen.findByRole('table', { name: 'Stock' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Stock explorer' })).toBeInTheDocument();
    expect(screen.getAllByRole('navigation', { name: /breadcrumb/i })).toHaveLength(1);
  });

  it.each([
    { tile: /Waiting for put-away/, heading: 'Putaway' },
    { tile: /Ready to issue/, heading: 'Allocation board' },
    { tile: /Open counts/, heading: 'Stock counts' },
  ])(
    'INV-W2 TC1 the $tile tile opens its route when every grant is given',
    async ({ tile, heading }) => {
      const menu = menuWith(workGrants, 'Sam Lee');
      sessionState.menu = menu;
      const fetchImpl = await inventoryPagesFetch(menu);
      vi.stubGlobal('fetch', fetchImpl);

      renderAt('/inventory/home', webRoutes);
      const button = await screen.findByRole('button', { name: tile });
      expect(requestsTo(fetchImpl, inventoryReadPaths.putAwayQueue).length).toBeGreaterThan(0);
      expect(requestsTo(fetchImpl, allocationBoardPaths.summary).length).toBeGreaterThan(0);
      expect(requestsTo(fetchImpl, stockCountPaths.counts).length).toBeGreaterThan(0);
      fireEvent.click(button);

      expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    },
  );

  it('INV-W2 TC1 the home opens the stock explorer from the state card', async () => {
    const menu = menuWith(workGrants);
    sessionState.menu = menu;
    vi.stubGlobal('fetch', await inventoryPagesFetch(menu));

    renderAt('/inventory/home', webRoutes);
    fireEvent.click(await screen.findByRole('button', { name: 'Open stock explorer' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Stock explorer' }),
    ).toBeInTheDocument();
  });

  it('INV-W2 TC2 with only the stock view the home makes no board or count request and says what access is missing', async () => {
    const menu = menuWith(sliceGrants);
    sessionState.menu = menu;
    const fetchImpl = await inventoryPagesFetch(menu);
    vi.stubGlobal('fetch', fetchImpl);

    renderAt('/inventory/home', webRoutes);

    expect(await screen.findByText('Needs access to material requests')).toBeInTheDocument();
    expect(screen.getByText('Needs access to stock counts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ready to issue/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Open counts/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Waiting for put-away/ })).toBeNull();
    expect(requestsTo(fetchImpl, allocationBoardPaths.summary)).toHaveLength(0);
    expect(requestsTo(fetchImpl, stockCountPaths.counts)).toHaveLength(0);
  });

  it('INV-W2 TC2 a person who may only edit counts gets no count read and is told the access is missing', async () => {
    const menu = menuWith([
      ...sliceGrants,
      { module: 'inventory', menu: 'stock-count', actions: ['edit'] },
    ]);
    sessionState.menu = menu;
    const fetchImpl = await inventoryPagesFetch(menu);
    vi.stubGlobal('fetch', fetchImpl);

    renderAt('/inventory/home', webRoutes);

    expect(await screen.findByText('Needs access to stock counts')).toBeInTheDocument();
    expect(requestsTo(fetchImpl, stockCountPaths.counts)).toHaveLength(0);
  });

  it('INV-W2 TC1 with the request grant but no count grant, Ready to issue opens and Open counts does not', async () => {
    const menu = menuWith([
      ...sliceGrants,
      { module: 'inventory', menu: 'material-request', actions: ['view'] },
    ]);
    sessionState.menu = menu;
    vi.stubGlobal('fetch', await inventoryPagesFetch(menu));

    renderAt('/inventory/home', webRoutes);

    expect(await screen.findByRole('button', { name: /Ready to issue/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open counts/ })).toBeNull();
  });

  it('INV-W2 TC3 the stock explorer offers Allocate only with the request grant', async () => {
    sessionState.menu = menuWith(workGrants);
    vi.stubGlobal('fetch', await inventoryPagesFetch(sessionState.menu));
    renderAt('/inventory/stock', webRoutes);
    fireEvent.click(await screen.findByRole('button', { name: 'Allocate' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Allocation board' }),
    ).toBeInTheDocument();
    cleanup();

    sessionState.menu = menuWith(sliceGrants);
    vi.stubGlobal('fetch', await inventoryPagesFetch(sessionState.menu));
    renderAt('/inventory/stock', webRoutes);
    await screen.findByRole('table', { name: 'Stock' });
    expect(screen.queryByRole('button', { name: 'Allocate' })).toBeNull();
  });

  it('#93 TC1 the stock page opens the explorer on the state in the address', async () => {
    const sample = new MemoryInventoryReadApi();
    const [wanted] = (await sample.stockStateLabels()).states;
    if (!wanted) {
      throw new Error('The sample has no stock states.');
    }

    const stockUrls = await openStockPage(
      `/inventory/stock?state=${encodeURIComponent(wanted.key)}`,
    );

    expect(
      stockUrls.every((url) => url.includes(`stateKey=${encodeURIComponent(wanted.key)}`)),
    ).toBe(true);
  });

  it('#93 TC2 the stock page shows the full list when the address names no state', async () => {
    const stockUrls = await openStockPage('/inventory/stock');

    expect(stockUrls.some((url) => url.includes('stateKey='))).toBe(false);
  });

  it('the receiving menu link with no receipt chosen goes to the inbound list', async () => {
    sessionState.menu = menuWith(sliceGrants);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ code: 'missing' }, 404)),
    );

    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/purchasing/receiving']}>
          <Routes>
            <Route path="/purchasing/inbound" element={<p>inbound-list</p>} />
            <Route path="/purchasing/receiving/*" element={<ReceivingPage />} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );

    expect(await screen.findByText('inbound-list')).toBeInTheDocument();
  });

  it('HOST-3 TC3 opens receiving from an inbound board row', async () => {
    sessionState.menu = menuWith(sliceGrants);
    const sample = await new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    }).inboundBoard({ pageSize: 5 });
    const row = sample.rows.find((item) => item.expectedReceiptId !== null);
    if (!row || row.expectedReceiptId === null || row.expectedReceiptNumber === null) {
      throw new Error('The sample has no expected receipt row.');
    }
    const boardRow: InboundBoardRow = row;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).startsWith(purchasingReadPaths.inboundSummary)) {
          return envelope({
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
        }
        if (String(url).startsWith(purchasingReadPaths.inboundBoard)) {
          return envelope({ rows: [boardRow], nextPageToken: null });
        }
        return json({ code: 'missing' }, 404);
      }),
    );

    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/purchasing/inbound']}>
          <Routes>
            <Route path="/purchasing/inbound" element={<InboundPage />} />
            <Route path="/purchasing/receiving/*" element={<p>opened-receiving</p>} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );

    const table = await screen.findByRole('table', { name: 'Inbound' });
    fireEvent.click(
      within(table).getByRole('button', { name: boardRow.expectedReceiptNumber ?? '' }),
    );
    expect(await screen.findByText('opened-receiving')).toBeInTheDocument();
  });

  it('HOST-3 TC4 loads, saves and confirms receiving without approve', async () => {
    sessionState.menu = menuWith(sliceGrants);
    const memory = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const { expectedReceipt, purchaseOrder } = purchasingReceivingSample;
    const draftBox: { current: GoodsReceiptDetail | null } = { current: null };

    const fetchImpl = vi.fn((url: RequestInfo | URL, init?: RequestInit) =>
      answerReceivingFetch({
        url,
        init,
        memory,
        expectedReceipt,
        purchaseOrder,
        draftBox,
      }),
    );
    vi.stubGlobal('fetch', fetchImpl);

    renderPage(`/purchasing/receiving/${receivingSampleIds.expectedReceipt}`, <ReceivingPage />);
    expect(await screen.findByRole('heading', { name: /^ER-\S+ · / })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(
        fetchImpl.mock.calls.some(
          ([url, init]) =>
            String(url) === purchasingCommandPaths.goodsReceiptDraft &&
            (init?.method ?? 'GET').toUpperCase() === 'POST',
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await waitFor(() => {
      expect(screen.getByText(/Confirmed as GRN-/).closest('[role="status"]')).not.toBeNull();
    });
    expect(
      fetchImpl.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/confirm') && (init?.method ?? 'GET').toUpperCase() === 'POST',
      ),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Back to inbound' })).toBeInTheDocument();
    expect(screen.queryByText(/Needs approval/i)).toBeNull();
  });

  it('HOST-3 TC5 opens a request and releases on disposition', async () => {
    sessionState.menu = menuWith(sliceGrants);
    const worklist = await new MemoryQualityReadApi([readyRequestSample]).worklist({
      pageSize: 10,
    });
    const dispositionPath = qualityCommandPaths.disposition.replace(
      '{requestId}',
      encodeURIComponent(readyRequestSample.requestId),
    );
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (path.startsWith(qualityReadPaths.worklist)) {
        return envelope(worklist);
      }
      if (path === `/v1/quality/requests/${readyRequestSample.requestId}` && method === 'GET') {
        return envelope(readyRequestSample);
      }
      if (path === dispositionPath && method === 'POST') {
        return envelope({
          commandId: '0199b2a0-7c31-7abc-8def-000000000010',
          dispositionId: '0199b2a0-7c31-7abc-8def-000000000011',
          version: 1,
          state: 'posted',
          movementId: '0199b2a0-7c31-7abc-8def-000000000012',
        });
      }
      return json({ code: 'missing' }, 404);
    });
    vi.stubGlobal('fetch', fetchImpl);

    render(
      <UiKitProvider timeZone="UTC">
        <MemoryRouter initialEntries={['/quality/worklist']}>
          <Routes>
            <Route path="/quality/worklist" element={<WorklistPage />} />
            <Route path="/quality/requests/*" element={<p>opened-request</p>} />
          </Routes>
        </MemoryRouter>
      </UiKitProvider>,
    );
    const ready = await screen.findByRole('region', { name: /^Ready/ });
    fireEvent.click(within(ready).getByRole('button', { name: readyRequestSample.number }));
    expect(await screen.findByText('opened-request')).toBeInTheDocument();
    cleanup();

    renderPage(`/quality/requests/${readyRequestSample.requestId}`, <DispositionPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Release' }));
    expect(await screen.findByText('Released')).toBeInTheDocument();
  });

  it('HOST-3 TC6 denies each slice route without its permission', async () => {
    const cases: Array<{ path: string; permission: string }> = [
      { path: '/inventory/stock', permission: 'inventory.stock.view' },
      { path: '/inventory/home', permission: 'inventory.stock.view' },
      { path: '/purchasing/inbound', permission: 'purchasing.expected-receipt.view' },
      {
        path: `/purchasing/receiving/${receivingSampleIds.expectedReceipt}`,
        permission: 'purchasing.goods-receipt.save',
      },
      { path: '/quality/worklist', permission: 'quality.request.view' },
      {
        path: `/quality/requests/${readyRequestSample.requestId}`,
        permission: 'quality.disposition.save',
      },
    ];

    for (const item of cases) {
      cleanup();
      queryClient.clear();
      sessionState.menu = null;
      vi.stubGlobal(
        'fetch',
        installShellFetch(menuWith([{ module: 'master-data', menu: 'branch', actions: ['view'] }])),
      );
      renderAt(item.path, webRoutes);
      expect(await screen.findByText("You don't have access to this screen.")).toBeTruthy();
      expect(screen.getByText('Code AUTH-005')).toBeTruthy();
      expect(item.permission.length).toBeGreaterThan(0);
    }
  });

  it.each([
    {
      page: 'receiving',
      path: `/purchasing/receiving/${receivingSampleIds.expectedReceipt}`,
      selected: 'Inbound control tower',
    },
    {
      page: 'decision',
      path: `/quality/requests/${readyRequestSample.requestId}`,
      selected: 'Worklist',
    },
  ])('SP-T04 TC3 keeps $selected selected on the $page page', async ({ path, selected }) => {
    sessionState.menu = menuWith(sliceGrants);
    vi.stubGlobal('fetch', installShellFetch(sessionState.menu));
    renderAt(path, webRoutes);
    await waitFor(() => {
      const current = Array.from(document.querySelectorAll('[aria-current="page"]'));
      expect(current.map((node) => node.textContent?.trim())).toContain(selected);
    });
  });

  it('#720 TC3 the routed put-away page shows one Putaway heading and one crumb trail', async () => {
    sessionState.menu = menuWith([{ module: 'inventory', menu: 'put-away', actions: ['save'] }]);
    const queue = await new MemoryInventoryReadApi().putAwayQueue({
      bucket: 'released',
      pageSize: 20,
    });
    const shellFetch = installShellFetch(sessionState.menu);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) =>
        String(url).startsWith(inventoryReadPaths.putAwayQueue) ? envelope(queue) : shellFetch(url),
      ),
    );
    renderAt('/inventory/put-away', webRoutes);
    await screen.findByRole('region', { name: 'Rack' });

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Putaway' })).toBeInTheDocument();
    expect(screen.getAllByRole('navigation', { name: /breadcrumb/i })).toHaveLength(1);
  });

  it('INS-U10 TC2 the routed worklist shows one Inspection worklist heading and one crumb trail', async () => {
    sessionState.menu = menuWith([{ module: 'quality', menu: 'request', actions: ['view'] }]);
    const worklist = await new MemoryQualityReadApi().worklist({ pageSize: 20 });
    const shellFetch = installShellFetch(sessionState.menu);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) =>
        String(url).startsWith(qualityReadPaths.worklist) ? envelope(worklist) : shellFetch(url),
      ),
    );
    renderAt('/quality/worklist', webRoutes);
    await screen.findByRole('heading', { level: 1, name: 'Inspection worklist' });

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('navigation', { name: /breadcrumb/i })).toHaveLength(1);
  });

  it('#751 TC1 the routed inbound board shows one heading and one crumb trail', async () => {
    sessionState.menu = menuWith([
      { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
    ]);
    const summary = {
      businessDate: '2026-12-09',
      expectedToday: 0,
      overdue: 0,
      unloading: 0,
      openGoodsReceipts: 0,
      openWithDiscrepancies: 0,
      unloadingAverageMinutes: null,
      activeTotal: 0,
      nextSevenDaysTotal: 0,
    };
    const shellFetch = installShellFetch(sessionState.menu);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).startsWith(purchasingReadPaths.inboundSummary)) {
          return envelope(summary);
        }
        if (String(url).startsWith(purchasingReadPaths.inboundBoard)) {
          return envelope({ rows: [], nextPageToken: null });
        }
        return shellFetch(url);
      }),
    );
    renderAt('/purchasing/inbound', webRoutes);
    await screen.findByRole('tablist', { name: 'View' });

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('navigation', { name: /breadcrumb/i })).toHaveLength(1);
  });
});
