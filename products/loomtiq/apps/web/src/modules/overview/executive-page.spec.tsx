import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { ArrivalPackages, InboundSummary, WorklistRow } from '@loomtiq/contracts';
import { integrationSampleIds, MemoryIntegrationApi } from '@loomtiq/integration/ui';
import { MemoryInventoryMeasuresApi, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { MemoryPurchasingMeasuresApi, MemoryPurchasingReadApi } from '@loomtiq/purchasing/ui';
import { MemoryQualityReadApi, readyRequestSample } from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import ExecutivePage from './executive-page';
import { receivingSample } from './receiving-sample';

const session = vi.hoisted(
  (): Pick<MenuResponse, 'activeBranchId'> & { grants: MenuResponse['menus'] } => ({
    grants: [],
    activeBranchId: null,
  }),
);
const ports = vi.hoisted(
  (): {
    purchasing: MemoryPurchasingReadApi | null;
    quality: MemoryQualityReadApi | null;
    inventory: MemoryInventoryReadApi | null;
    receivingMeasures: MemoryPurchasingMeasuresApi | null;
    inventoryMeasures: MemoryInventoryMeasuresApi | null;
    integration: MemoryIntegrationApi | null;
  } => ({
    purchasing: null,
    quality: null,
    inventory: null,
    receivingMeasures: null,
    inventoryMeasures: null,
    integration: null,
  }),
);

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => ports.purchasing,
  httpPurchasingMeasuresApi: () => ports.receivingMeasures,
}));
vi.mock('@loomtiq/quality/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/quality/ui')>()),
  httpQualityApi: () => ports.quality,
}));
vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => ports.inventory,
  httpInventoryMeasuresApi: () => ports.inventoryMeasures,
}));
vi.mock('@loomtiq/integration/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/integration/ui')>()),
  httpIntegrationApi: () => ports.integration,
}));
vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: session.grants, activeBranchId: session.activeBranchId } satisfies Pick<
      MenuResponse,
      'menus' | 'activeBranchId'
    >,
  }),
}));

const arrivalsRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };
const inspectionRight = { module: 'quality', menu: 'request', actions: ['view'] };
const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const decideRight = { module: 'quality', menu: 'disposition', actions: ['save'] };
const stockCountRight = { module: 'inventory', menu: 'stock-count', actions: ['view'] };
const postingsRight = { module: 'integration', menu: 'delivery', actions: ['view'] };
const allRights = [
  arrivalsRight,
  inspectionRight,
  stockRight,
  stockCountRight,
  decideRight,
  postingsRight,
];

const summary: InboundSummary = {
  businessDate: '2026-12-23',
  expectedToday: 7,
  overdue: 3,
  unloading: 2,
  openGoodsReceipts: 4,
  openWithDiscrepancies: 1,
  unloadingAverageMinutes: 35,
  activeTotal: 12,
  nextSevenDaysTotal: 9,
};

const arrivalPackages: ArrivalPackages = {
  expectedNextSevenDays: 320,
  atGateOrUnloading: 45,
  receiptOpen: 60,
};

/** Requests in the given states, numbered IR-1, IR-2 and so on; the last one has no due date. */
function requestsIn(states: readonly WorklistRow['state'][]): WorklistRow[] {
  return states.map((state, index) => ({
    ...readyRequestSample,
    requestId: `0199b2a0-7c31-7abc-8def-55${String(index).padStart(10, '0')}`,
    number: `IR-${String(index + 1)}`,
    state,
    dueDate: index === states.length - 1 ? null : '2026-12-24',
  }));
}

const sixToDecide = requestsIn([
  'awaiting_decision',
  'awaiting_decision',
  'awaiting_decision',
  'awaiting_decision',
  'awaiting_decision',
  'awaiting_decision',
  'requested',
  'requested',
  'ready',
  'in_progress',
  'decided',
]);

function usePorts(rows: readonly WorklistRow[] = sixToDecide) {
  const purchasing = new MemoryPurchasingReadApi();
  purchasing.inboundSummary = vi.fn(() => Promise.resolve(summary));
  const quality = new MemoryQualityReadApi(rows);
  const inventory = new MemoryInventoryReadApi();
  const receivingMeasures = new MemoryPurchasingMeasuresApi(
    {
      last_30_days: receivingSample,
      this_week: receivingSample,
      quarter_to_date: {
        ...receivingSample,
        dockToStock: {
          ...receivingSample.dockToStock,
          current: receivingSample.dockToStock.previous,
        },
      },
    },
    arrivalPackages,
  );
  const inventoryMeasures = new MemoryInventoryMeasuresApi();
  const integration = new MemoryIntegrationApi({ withSampleConnections: true });
  const apis = {
    purchasing,
    quality,
    inventory,
    receivingMeasures,
    inventoryMeasures,
    integration,
  };
  Object.assign(ports, apis);
  return apis;
}

function OpenedPath() {
  const { pathname, search } = useLocation();
  return <p>{`Opened ${pathname}${search}`}</p>;
}

function renderPage(colorScheme: UiKitProviderProps['colorScheme'] = 'light') {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <MemoryRouter initialEntries={['/overview/executive']}>
        <Routes>
          <Route path="/overview/executive" element={<ExecutivePage />} />
          <Route path="*" element={<OpenedPath />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
}

function card(name: string) {
  return within(screen.getByRole('region', { name }));
}

/** The label and figure pairs a card shows, in order. */
async function figuresOf(name: string) {
  const labels = await card(name).findAllByRole('term');
  const figures = card(name).getAllByRole('definition');
  return labels.map((label, index) => [label.textContent, figures[index]?.textContent]);
}

function cardNames() {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

beforeEach(() => {
  session.activeBranchId = integrationSampleIds.firstBranch;
});

afterEach(() => {
  cleanup();
  session.grants = [];
});

describe('executive page', () => {
  it('#86 TC1 shows the counts of arrivals, inspections, stock and waiting decisions', async () => {
    session.grants = allRights;
    usePorts();
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Executive MIS' })).toBeVisible();
    expect(cardNames()).toEqual([
      'Dock-to-stock, median hours by week',
      'Material pipeline right now',
      'Store stock by state',
      'Needs a decision',
      'Arrivals now',
      'Inspection',
    ]);
    expect(await figuresOf('Arrivals now')).toEqual([
      ['Expected today', '7'],
      ['Overdue', '3'],
      ['Unloading', '2'],
    ]);
    expect(await figuresOf('Inspection')).toEqual([
      ['Material requested', '2'],
      ['Ready', '1'],
      ['In progress', '1'],
      ['Awaiting decision', '6'],
    ]);
    expect(
      await card('Store stock by state').findByRole('button', { name: 'Open Quality pending' }),
    ).toBeVisible();
    const rows = await card('Needs a decision').findAllByRole('row');
    expect(rows.slice(1).map((row) => within(row).getByRole('button').textContent)).toEqual([
      'IR-1',
      'IR-2',
      'IR-3',
      'IR-4',
      'IR-5',
    ]);
    expect(card('Needs a decision').getAllByText('24 Dec 2026')).toHaveLength(5);
  });

  it('#86 TC2 shows only the inspection and decision cards with only the inspection grant', async () => {
    session.grants = [inspectionRight];
    const { purchasing, inventory } = usePorts();
    const stockSummary = vi.spyOn(inventory, 'stockSummary');
    renderPage();

    await card('Needs a decision').findByRole('table');

    expect(cardNames()).toEqual(['Needs a decision', 'Inspection']);
    expect(purchasing.inboundSummary).not.toHaveBeenCalled();
    expect(stockSummary).not.toHaveBeenCalled();
  });

  it('#86 TC2 needs the view action itself, not another action on the screen', () => {
    session.grants = [{ ...arrivalsRight, actions: ['save'] }];
    usePorts();
    renderPage();

    expect(screen.getByText('Code AUTH-005')).toBeVisible();
  });

  it('#1281 TC2 #1282 TC4 another period reads the tiles again, and neither the trend nor the stock', async () => {
    session.grants = allRights;
    const { receivingMeasures, quality, inventoryMeasures } = usePorts();
    const readReceiving = vi.spyOn(receivingMeasures, 'receivingMeasures');
    const readQuality = vi.spyOn(quality, 'measures');
    const readCounts = vi.spyOn(inventoryMeasures, 'countMeasures');
    const readStock = vi.spyOn(inventoryMeasures, 'stockMeasures');
    renderPage();
    const user = userEvent.setup();
    await screen.findByRole('button', { name: /^Dock-to-stock \(median\) 31\.5 h/ });

    await screen.findByRole('table', { name: 'Dock-to-stock, median hours by week' });
    await card('Material pipeline right now').findByRole('list');
    [readReceiving, readQuality, readCounts, readStock].forEach((read) => read.mockClear());

    await user.click(screen.getByRole('combobox', { name: 'Period' }));
    await user.click(await screen.findByTitle('Quarter to date'));

    expect(
      await screen.findByRole('button', { name: /^Dock-to-stock \(median\) 27\.3 h/ }),
    ).toBeVisible();
    expect(readReceiving.mock.calls).toEqual([['quarter_to_date']]);
    const newPeriodOnly = [[{ period: 'quarter_to_date' }]];
    expect(readQuality.mock.calls).toEqual(newPeriodOnly);
    expect(readCounts.mock.calls).toEqual(newPeriodOnly);
    expect(readStock).not.toHaveBeenCalled();
  });

  it('#1281 TC5 shows only the hold tile and no period with only the stock grant', async () => {
    session.grants = [stockRight];
    const { receivingMeasures } = usePorts();
    const readReceiving = vi.spyOn(receivingMeasures, 'receivingMeasures');
    renderPage();

    expect(await screen.findByRole('button', { name: /^Stock on hold 2\.5%/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Dock-to-stock/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Period' })).toBeNull();
    expect(readReceiving).not.toHaveBeenCalled();
  });

  it.each([
    { right: inspectionRight, tile: /^First-pass inspection yield 94\.0%/ },
    { right: stockCountRight, tile: /^Record accuracy 98\.0%/ },
  ])('#1281 TC5 shows one tile and the period with only the $right.menu grant', async (example) => {
    session.grants = [example.right];
    usePorts();
    renderPage();

    expect(await screen.findByRole('button', { name: example.tile })).toBeVisible();
    expect(screen.getAllByText(/: loaded$/)).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeVisible();
  });

  it('#1281 TC5 shows the receiving tiles and the period, without the hold tile, with only the arrivals grant', async () => {
    session.grants = [arrivalsRight];
    const { inventoryMeasures } = usePorts();
    const readStock = vi.spyOn(inventoryMeasures, 'stockMeasures');
    renderPage();

    expect(await screen.findByRole('button', { name: /78\.0%/ })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Stock on hold/ })).toBeNull();
    expect(readStock).not.toHaveBeenCalled();
  });

  it('#86 TC3 shows Try again only on the card whose read failed and reads that card again', async () => {
    session.grants = allRights;
    const { purchasing, quality } = usePorts();
    const worklist = vi.spyOn(quality, 'worklist');
    purchasing.inboundSummary = vi
      .fn<() => Promise<InboundSummary>>()
      .mockRejectedValueOnce(new Error('The purchasing service is down.'))
      .mockResolvedValue(summary);
    renderPage();

    const retry = await card('Arrivals now').findByRole('button', { name: 'Try again' });
    await card('Needs a decision').findByRole('table');
    await figuresOf('Inspection');
    expect(card('Arrivals now').getByText('Arrivals could not be loaded.')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    worklist.mockClear();

    await userEvent.setup().click(retry);

    expect(await figuresOf('Arrivals now')).toContainEqual(['Expected today', '7']);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(worklist).not.toHaveBeenCalled();
  });

  it('#1282 TC5 shows Try again only on the pipeline when the arriving packages fail', async () => {
    session.grants = allRights;
    const { receivingMeasures } = usePorts();
    vi.spyOn(receivingMeasures, 'arrivalPackages').mockRejectedValue(
      new Error('The purchasing service is down.'),
    );
    renderPage();

    const pipeline = card('Material pipeline right now');
    expect(await pipeline.findByRole('button', { name: 'Try again' })).toBeVisible();
    await screen.findByRole('table', { name: 'Dock-to-stock, median hours by week' });
    await screen.findByText('Receiving measures: loaded');
    await screen.findByText('Stock on hold: loaded');
    expect(screen.getAllByRole('button', { name: /Try again/ })).toHaveLength(1);
  });

  it('#1282 TC3 shows the pipeline without the trend with only the stock grant', async () => {
    session.grants = [stockRight];
    usePorts();
    renderPage();

    expect(await card('Material pipeline right now').findAllByRole('listitem')).toHaveLength(2);
    expect(cardNames()).toEqual(['Material pipeline right now', 'Store stock by state']);
  });

  it('#86 TC3 reads the stock card again from its own Try again', async () => {
    session.grants = [stockRight];
    const { inventory } = usePorts();
    vi.spyOn(inventory, 'stockSummary').mockRejectedValueOnce(new Error('The stock is down.'));
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Open Quality pending' })).toBeVisible();
  });

  it('#86 TC4 denies access without any of the four grants', () => {
    session.grants = [decideRight];
    usePorts();
    renderPage();

    expect(screen.getByText('Code AUTH-005')).toBeVisible();
  });

  it.each([
    { button: 'IR-2', path: '/quality/requests/0199b2a0-7c31-7abc-8def-550000000001' },
    { button: 'Open worklist', path: '/quality/worklist' },
    { button: 'Open Quality pending', path: '/inventory/stock?state=quality_pending' },
  ])('#86 TC5 opens $path from $button', async ({ button, path }) => {
    session.grants = allRights;
    usePorts();
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: button }));

    expect(screen.getByText(`Opened ${path}`)).toBeInTheDocument();
  });

  it.each([
    { tile: /^Dock-to-stock \(median\) 31\.5 h/, path: '/purchasing/inbound' },
    { tile: /^Receipts confirmed same day 78\.0%/, path: '/purchasing/inbound' },
    { tile: /^First-pass inspection yield 94\.0%/, path: '/quality/worklist' },
    { tile: /^Stock on hold 2\.5%/, path: '/inventory/stock' },
    { tile: /^Record accuracy 98\.0%/, path: '/inventory/counts' },
  ])('#1281 TC1 opens $path from the tile $tile', async ({ tile, path }) => {
    session.grants = allRights;
    usePorts();
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: tile }));

    expect(screen.getByText(`Opened ${path}`)).toBeInTheDocument();
  });

  it('#1283 TC4 opens the runs of the branch connection from the postings tile', async () => {
    session.grants = [postingsRight];
    usePorts();
    renderPage();

    await screen.findByText('Postings pending / failed: loaded');

    await userEvent.setup().click(screen.getByRole('button', { name: /^Postings/ }));

    expect(
      screen.getByText(
        `Opened /connectors/runs?connection=${integrationSampleIds.healthyConnection}`,
      ),
    ).toBeInTheDocument();
  });

  it('#1283 TC3 neither draws nor reads the postings without the delivery grant', async () => {
    session.grants = [stockRight];
    const { integration } = usePorts();
    const health = vi.spyOn(integration, 'health');
    const backlog = vi.spyOn(integration, 'backlog');
    renderPage();

    await screen.findByText('Stock on hold: loaded');

    expect(screen.queryByRole('button', { name: /^Postings/ })).toBeNull();
    expect(health).not.toHaveBeenCalled();
    expect(backlog).not.toHaveBeenCalled();
  });

  it('#1283 TC3 does not read the postings while no branch is active', () => {
    session.grants = [postingsRight];
    session.activeBranchId = null;
    const { integration } = usePorts();
    const health = vi.spyOn(integration, 'health');
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Executive MIS' })).toBeVisible();
    expect(health).not.toHaveBeenCalled();
  });

  it('#86 TC5 shows the numbers as text to a person who may not decide', async () => {
    session.grants = [inspectionRight];
    usePorts();
    renderPage();

    expect(await card('Needs a decision').findByRole('cell', { name: 'IR-1' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'IR-1' })).toBeNull();
  });

  it('#86 TC5 shows a dash for a request without a due date', async () => {
    session.grants = [inspectionRight];
    usePorts(requestsIn(['awaiting_decision']));
    renderPage();
    expect(await card('Needs a decision').findByRole('cell', { name: '—' })).toBeVisible();
  });

  it('#86 TC5 says when nothing waits for a decision', async () => {
    session.grants = [inspectionRight];
    usePorts(requestsIn(['ready']));
    renderPage();
    expect(
      await card('Needs a decision').findByText('Nothing waits for a decision.'),
    ).toBeVisible();
  });

  it.each(['light', 'dark'] as const)('#86 TC6 has no axe violations in %s', async (scheme) => {
    session.grants = allRights;
    usePorts();
    const { container } = renderPage(scheme);
    await card('Needs a decision').findByRole('table');
    await screen.findByRole('button', { name: 'Open Quality pending' });
    await figuresOf('Arrivals now');
    await figuresOf('Inspection');
    await screen.findByRole('table', { name: 'Dock-to-stock, median hours by week' });
    await card('Material pipeline right now').findByRole('list');
    await waitFor(() => {
      expect(screen.getAllByText(/: loaded$/)).toHaveLength(5);
    });

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
