import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { ArrivalPackages } from '@loomtiq/contracts';
import { integrationSampleIds, MemoryIntegrationApi } from '@loomtiq/integration/ui';
import {
  MemoryInventoryMeasuresApi,
  MemoryInventoryReadApi,
  MemoryStockCountApi,
} from '@loomtiq/inventory/ui';
import { MemoryPurchasingMeasuresApi, MemoryPurchasingReadApi } from '@loomtiq/purchasing/ui';
import { MemoryQualityReadApi } from '@loomtiq/quality/ui';
import { translate, UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { disputedReceipt, waitingLot } from './decision-samples';
import ExecutivePage from './executive-page';
import { receivingSample } from './receiving-sample';

const session = vi.hoisted(
  (): Pick<MenuResponse, 'activeBranchId' | 'branchOptions'> & {
    grants: MenuResponse['menus'];
  } => ({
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
    stockCounts: MemoryStockCountApi | null;
    integration: MemoryIntegrationApi | null;
  } => ({
    purchasing: null,
    quality: null,
    inventory: null,
    receivingMeasures: null,
    inventoryMeasures: null,
    stockCounts: null,
    integration: null,
  }),
);

const saveFile = vi.hoisted(() => vi.fn<typeof import('@loomtiq/ui/form').downloadFile>());

vi.mock('@loomtiq/ui/form', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/ui/form')>()),
  downloadFile: saveFile,
}));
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
  httpStockCountApi: () => ports.stockCounts,
}));
vi.mock('@loomtiq/integration/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/integration/ui')>()),
  httpIntegrationApi: () => ports.integration,
}));
vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      menus: session.grants,
      activeBranchId: session.activeBranchId,
      branchOptions: session.branchOptions,
    } satisfies Pick<MenuResponse, 'menus' | 'activeBranchId' | 'branchOptions'>,
  }),
}));

const arrivalsRight = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };
const goodsReceiptRight = { module: 'purchasing', menu: 'goods-receipt', actions: ['view'] };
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

const arrivalPackages: ArrivalPackages = {
  expectedNextSevenDays: 320,
  atGateOrUnloading: 45,
  receiptOpen: 60,
};

function usePorts() {
  const purchasing = new MemoryPurchasingReadApi();
  const quality = new MemoryQualityReadApi([waitingLot]);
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
  const stockCounts = new MemoryStockCountApi();
  const integration = new MemoryIntegrationApi({ withSampleConnections: true });
  const apis = {
    purchasing,
    quality,
    inventory,
    receivingMeasures,
    inventoryMeasures,
    stockCounts,
    integration,
  };
  Object.assign(ports, apis);
  return apis;
}

function OpenedPath() {
  const { pathname, search } = useLocation();
  return <p>{`Opened ${pathname}${search}`}</p>;
}

function renderPage(colorScheme: UiKitProviderProps['colorScheme'] = 'light', timeZone = 'UTC') {
  return render(
    <UiKitProvider timeZone={timeZone} colorScheme={colorScheme}>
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

function cardNames() {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

const firstBranch = {
  id: integrationSampleIds.firstBranch,
  code: 'P03',
  name: 'Unit P03',
  isDefault: true,
  division: null,
};

const exportButton = () => screen.getByRole('button', { name: 'Export' });

/** Presses Export once it can be pressed, and gives the text of the file it saves. */
async function savedText(): Promise<string> {
  await waitFor(() => {
    expect(exportButton()).toBeEnabled();
  });
  saveFile.mockClear();
  await userEvent.setup().click(exportButton());
  const [file] = saveFile.mock.lastCall ?? [];
  if (file === undefined || !('text' in file)) {
    throw new Error('Export saved no text file.');
  }
  return file.text;
}

/** The first cell of each line below the headings, each once. */
function sectionsOf(lines: readonly string[]): string[] {
  const firstFigure = lines.findIndex((line) => line.startsWith('Section,')) + 1;
  const sections = lines
    .slice(firstFigure, -1)
    .map((line) => /^("[^"]*"|[^,]*),/.exec(line)?.[1] ?? line);
  return [...new Set(sections)];
}

beforeEach(() => {
  session.activeBranchId = integrationSampleIds.firstBranch;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  session.grants = [];
  session.branchOptions = undefined;
});

describe('executive page', () => {
  it('#1284 TC7 shows the four cards of the design in its order, below the title', async () => {
    session.grants = allRights;
    usePorts();
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Material readiness' })).toBeVisible();
    expect(cardNames()).toEqual([
      'Dock-to-stock, median hours by week',
      'Material pipeline right now',
      'Stock by state',
      'Needs a decision',
    ]);
    expect(
      await card('Stock by state').findByRole('button', { name: /^Quality pending/ }),
    ).toBeVisible();
    expect(await card('Needs a decision').findByRole('table')).toBeVisible();
  });

  it('#1284 TC7 names the branch in the title once its name is known', () => {
    session.grants = allRights;
    session.branchOptions = [firstBranch];
    usePorts();
    renderPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Material readiness — Unit P03' }),
    ).toBeVisible();
  });

  it('#86 TC2 #1284 TC3 shows only the decisions card, over lots alone, with only the inspection grant', async () => {
    session.grants = [inspectionRight];
    const { purchasing, inventory, integration, stockCounts } = usePorts();
    const otherReads = [
      vi.spyOn(inventory, 'stockSummary'),
      vi.spyOn(purchasing, 'inboundBoard'),
      vi.spyOn(integration, 'deliveries'),
      vi.spyOn(stockCounts, 'counts'),
    ];
    renderPage();

    await card('Needs a decision').findByRole('table');

    expect(cardNames()).toEqual(['Needs a decision']);
    otherReads.forEach((read) => {
      expect(read).not.toHaveBeenCalled();
    });
  });

  it.each([arrivalsRight, stockCountRight, postingsRight])(
    '#1284 TC3 shows the decisions card with only the $menu grant',
    async (right) => {
      session.grants = [right];
      usePorts();
      renderPage();

      expect(await screen.findByRole('region', { name: 'Needs a decision' })).toBeVisible();
    },
  );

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
    expect(cardNames()).toEqual(['Material pipeline right now', 'Stock by state']);
  });

  it('#86 TC3 reads the stock card again from its own Try again', async () => {
    session.grants = [stockRight];
    const { inventory } = usePorts();
    vi.spyOn(inventory, 'stockSummary').mockRejectedValueOnce(new Error('The stock is down.'));
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: /^Quality pending/ })).toBeVisible();
  });

  it('#86 TC4 denies access without a grant for any tile or card', () => {
    session.grants = [decideRight];
    usePorts();
    renderPage();

    expect(screen.getByText('Code AUTH-005')).toBeVisible();
  });

  it.each([
    { button: /^Lot LOT-7/, path: `/quality/requests/${waitingLot.requestId}` },
    { button: 'Worklist', path: '/quality/worklist' },
    { button: /^Quality pending/, path: '/inventory/stock?state=quality_pending' },
  ])('#86 TC5 opens $path from $button', async ({ button, path }) => {
    session.grants = [inspectionRight, decideRight, stockRight];
    usePorts();
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: button }));

    expect(screen.getByText(`Opened ${path}`)).toBeInTheDocument();
  });

  it('#1284 TC5 opens a receipt with the right to see goods receipts', async () => {
    session.grants = [arrivalsRight, goodsReceiptRight];
    const { purchasing } = usePorts();
    vi.spyOn(purchasing, 'inboundBoard').mockResolvedValue({
      rows: [disputedReceipt],
      nextPageToken: null,
    });
    renderPage();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'ER-0918' }));

    expect(screen.getByText(/^Opened \/purchasing\/receiving\//)).toBeInTheDocument();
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

    expect(screen.getByRole('heading', { level: 1, name: 'Material readiness' })).toBeVisible();
    expect(health).not.toHaveBeenCalled();
  });

  it('#1285 TC1 saves every figure on the page, once all have loaded', async () => {
    session.grants = allRights;
    session.branchOptions = [firstBranch];
    usePorts();
    renderPage();
    expect(exportButton()).toBeDisabled();

    const lines = (await savedText()).split('\r\n');

    expect(lines.slice(0, 2)).toEqual(['\uFEFFBranch,Unit P03', 'Period,Last 30 days']);
    expect(lines).toEqual(
      expect.arrayContaining([
        'Key measures,Dock-to-stock (median),31.5,h,27.3',
        'Key measures,Receipts confirmed same day,78.0,%,72.0',
        'Key measures,First-pass inspection yield,94.0,%,91.7',
        'Key measures,Stock on hold,2.5,%,',
        expect.stringMatching(/^Key measures,Record accuracy,98\.0,%,/),
        expect.stringMatching(/^Key measures,Postings pending \/ failed,\d+,documents,$/),
        'Material pipeline right now,Expected in 7 days,320,packages,',
      ]),
    );
    expect(sectionsOf(lines)).toEqual([
      'Key measures',
      '"Dock-to-stock, median hours by week"',
      'Material pipeline right now',
      'Stock by state',
      'Needs a decision',
    ]);
  });

  it('#1285 TC1 saves the figures of the period that is shown', async () => {
    session.grants = [arrivalsRight];
    usePorts();
    renderPage();
    await screen.findByRole('button', { name: /^Dock-to-stock \(median\) 31\.5 h/ });
    const user = userEvent.setup();

    await user.click(screen.getByRole('combobox', { name: 'Period' }));
    await user.click(await screen.findByTitle('Quarter to date'));
    const text = await savedText();

    expect(text).toContain('Period,Quarter to date\r\n');
    expect(text).toContain('Key measures,Dock-to-stock (median),27.3,h,27.3\r\n');
  });

  it('#1285 TC3 names the card that did not load in the file', async () => {
    session.grants = [stockRight];
    const { inventory } = usePorts();
    vi.spyOn(inventory, 'stockSummary').mockRejectedValue(new Error('The stock is down.'));
    renderPage();

    const text = await savedText();

    expect(text).toContain('Stock by state,Stock by state,Did not load\r\n');
  });

  it('#1285 TC4 leaves out the stock figures without the stock grant, and says so', async () => {
    session.grants = [arrivalsRight];
    usePorts();
    renderPage();

    const text = await savedText();

    expect(text).not.toMatch(/Stock on hold|Stock by state|In inspection,/);
    expect(text).toContain(translate('overview.executive.pipeline.withoutStock'));
  });

  it('#1285 TC4 leaves out the period when none of the figures follows it', async () => {
    session.grants = [stockRight];
    usePorts();
    renderPage();

    const text = await savedText();

    expect(text).toContain('Key measures,Stock on hold,2.5,%,');
    expect(text).not.toMatch(/Period,|Dock-to-stock/);
  });

  it('#1285 TC1 dates the file by the day at the branch on which the page was opened', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T20:00:00Z') });
    session.grants = [stockRight];
    usePorts();
    renderPage('light', 'Asia/Kolkata');
    vi.setSystemTime(new Date('2026-12-26T06:00:00Z'));

    const text = await savedText();

    expect(text).toContain('Business date,2026-12-25\r\n');
    expect(saveFile.mock.lastCall?.[0].fileName).toBe('executive-mis-2026-12-25.csv');
  });

  it.each(['light', 'dark'] as const)('#86 TC6 has no axe violations in %s', async (scheme) => {
    session.grants = allRights;
    usePorts();
    const { container } = renderPage(scheme);
    await card('Needs a decision').findByRole('table');
    await screen.findByRole('button', { name: /^Quality pending/ });
    await screen.findByRole('table', { name: 'Dock-to-stock, median hours by week' });
    await card('Material pipeline right now').findByRole('list');
    await waitFor(() => {
      expect(screen.getAllByText(/: loaded$/)).toHaveLength(5);
    });

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
