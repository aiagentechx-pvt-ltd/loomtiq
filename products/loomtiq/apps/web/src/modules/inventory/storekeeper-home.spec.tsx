import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type {
  AllocationBoardRow,
  PutAwayQueueRow,
  ScanReference,
  StockCountPage,
  StockLine,
  StockStateLabel,
} from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  MemoryMaterialRequestApi,
  MemoryStockCountApi,
  StorekeeperHome,
  type InventoryReadApi,
  type StorekeeperHomeProps,
} from '@loomtiq/inventory/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

function renderHome(
  api: InventoryReadApi,
  onOpenState: (stateKey: string) => void = () => undefined,
  {
    personName,
    onOpenStock,
    onOpenScanned,
    colorScheme = 'light',
    work = {},
  }: {
    personName?: string;
    onOpenStock?: () => void;
    onOpenScanned?: StorekeeperHomeProps['onOpenScanned'];
    colorScheme?: UiKitProviderProps['colorScheme'];
    work?: Pick<
      StorekeeperHomeProps,
      | 'onOpenPutAway'
      | 'requests'
      | 'onStartPick'
      | 'onOpenCount'
      | 'onOpenAllocation'
      | 'counts'
      | 'onOpenCounts'
    >;
  } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <StorekeeperHome
        api={api}
        onOpenState={onOpenState}
        onOpenStock={onOpenStock}
        onOpenScanned={onOpenScanned}
        personName={personName}
        {...work}
      />
    </UiKitProvider>,
  );
}

/** A stock built from the sample's first line, so a test controls the quantities and states it checks. */
async function stockOf(
  lines: ReadonlyArray<Pick<StockLine, 'stateKey' | 'onHand'>>,
  states?: readonly StockStateLabel[],
) {
  const sample = new MemoryInventoryReadApi();
  const { rows } = await sample.stock({ pageSize: 1 });
  const labels = states ?? (await sample.stockStateLabels()).states;
  const [template] = rows;
  if (!template) {
    throw new Error('The sample has no stock lines.');
  }
  return new MemoryInventoryReadApi({
    labels,
    lines: lines.map((line, index) => ({
      ...template,
      ...line,
      stockKeyId: `0199b2a0-7c31-7abc-8def-77${String(index).padStart(10, '0')}`,
    })),
    ledger: {},
    movements: [],
    putAwayQueue: [],
  });
}

function stateCard() {
  return screen.getByRole('region', { name: 'Store stock by state' });
}

function openButtonNames() {
  return within(stateCard())
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? '');
}

describe('storekeeper home', () => {
  it('INV-T10 TC3 adds quantities exactly per state and shows a second unit in the detail', async () => {
    const api = await stockOf([
      { stateKey: 'available', onHand: { value: '1.25', unit: 'MTR' } },
      { stateKey: 'available', onHand: { value: '2.50', unit: 'MTR' } },
      { stateKey: 'available', onHand: { value: '1200', unit: 'PCS' } },
    ]);
    renderHome(api);

    await screen.findByRole('button', { name: 'Open Available' });
    const legend = within(stateCard()).getAllByRole('list', { name: 'Legend' });

    expect(legend.map((list) => list.textContent)).toEqual([
      'Available3.75 m',
      'Available1,200 PCS',
    ]);
  });

  it('INV-T10 TC4 INV-H2 TC3 lists tiles in the labels order, leaves out an empty state and shows an unlabelled key', async () => {
    const api = await stockOf(
      [
        { stateKey: 'second', onHand: { value: '2', unit: 'PCS' } },
        { stateKey: 'unlabelled_state', onHand: { value: '3', unit: 'PCS' } },
        { stateKey: 'first', onHand: { value: '1', unit: 'PCS' } },
      ],
      [
        { key: 'second', label: 'Second', tone: 'amber', order: 1 },
        { key: 'empty', label: 'Empty', tone: 'rose', order: 2 },
        { key: 'first', label: 'First', tone: 'teal', order: 0 },
      ],
    );
    renderHome(api);

    await screen.findByRole('button', { name: 'Open First' });

    expect(openButtonNames()).toEqual(['Open First', 'Open Second', 'Open unlabelled_state']);
    const rows = Array.from(stateCard().querySelectorAll('.lq-status-rows-item'));
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^First.*1 PCS/),
      expect.stringMatching(/^Second.*2 PCS/),
      expect.stringMatching(/^unlabelled_state.*3 PCS/),
    ]);
  });

  it('INV-T10 TC5 opens the state of the chosen tile', async () => {
    const onOpenState = vi.fn();
    renderHome(new MemoryInventoryReadApi(), onOpenState);

    fireEvent.click(await screen.findByRole('button', { name: /Quality pending/ }));

    expect(onOpenState).toHaveBeenCalledExactlyOnceWith('quality_pending');
  });

  it('INV-H2 TC4 opens a state from its Open button and calls once', async () => {
    const onOpenState = vi.fn();
    renderHome(new MemoryInventoryReadApi(), onOpenState);

    fireEvent.click(await screen.findByRole('button', { name: 'Open Quality pending' }));

    expect(onOpenState).toHaveBeenCalledExactlyOnceWith('quality_pending');
  });

  it('INV-H2 TC5 links to the stock explorer only when the app gives a way to open it', async () => {
    const onOpenStock = vi.fn();
    const { unmount } = renderHome(new MemoryInventoryReadApi(), undefined, { onOpenStock });

    fireEvent.click(await screen.findByRole('button', { name: 'Open stock explorer' }));

    expect(onOpenStock).toHaveBeenCalledOnce();
    unmount();
    renderHome(new MemoryInventoryReadApi());
    await screen.findByRole('button', { name: 'Open Quality pending' });
    expect(screen.queryByRole('button', { name: 'Open stock explorer' })).toBeNull();
  });

  it('INV-T10 TC6 INV-H2 TC6 shows the error state when the summary cannot be read', async () => {
    const api = new MemoryInventoryReadApi();
    api.stockSummary = () => Promise.reject(new Error('The summary service is down.'));
    renderHome(api);

    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Available/ })).toBeNull();
  });

  it('says so when there is no stock', async () => {
    renderHome(await stockOf([]));

    expect(await screen.findByText('No stock on hand.')).toBeInTheDocument();
  });

  describe('frame', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('INV-H1 TC1 shows one h1 that greets a named person by the time of day, with crumbs and subtitle', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 20, 9, 0));
      renderHome(new MemoryInventoryReadApi(), undefined, { personName: 'Sam Lee' });

      await screen.findByRole('button', { name: /Quality pending/ });

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(
        screen.getByRole('heading', { level: 1, name: 'Good morning, Sam Lee' }),
      ).toBeVisible();
      // getByRole fails unless exactly one crumb trail is drawn.
      const trail = screen.getByRole('navigation', { name: /breadcrumb/i });
      expect(within(trail).getByText('Inventory')).toBeInTheDocument();
      expect(within(trail).getByText('Storekeeper home')).toBeInTheDocument();
      expect(
        screen.getByText("Your shift's work, the stock you hold and what needs a look."),
      ).toBeVisible();
    });

    it('INV-H1 TC1 names the screen when no person is given', async () => {
      renderHome(new MemoryInventoryReadApi());

      await screen.findByRole('button', { name: /Quality pending/ });

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1, name: 'Storekeeper home' })).toBeVisible();
    });

    it('INV-H1 TC2 turns the scan box off and names its reason when the app cannot open a scan', async () => {
      renderHome(await stockOf([]));

      const scan = await screen.findByRole('textbox', { name: 'Scan a code' });

      expect(scan).toBeDisabled();
      expect(scan).toHaveAccessibleDescription('Looking up by scan is not built yet');
    });

    it('INV-H1 TC3 shows the Next up card and the Watch out card', async () => {
      renderHome(new MemoryInventoryReadApi());

      expect(await screen.findByRole('region', { name: 'Next up' })).toBeVisible();
      expect(screen.getByRole('region', { name: 'Watch out' })).toBeVisible();
    });

    it('INV-H1 TC3 keeps the Next up card when the summary cannot be read', async () => {
      const api = new MemoryInventoryReadApi();
      api.stockSummary = () => Promise.reject(new Error('The summary service is down.'));
      renderHome(api);

      expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Next up' })).toBeVisible();
    });

    it.each(['light', 'dark'] as const)(
      'INV-H1 TC6 and INV-H2 TC7 have no axe violations in %s',
      async (scheme) => {
        const { container } = renderHome(new MemoryInventoryReadApi(), undefined, {
          personName: 'Sam Lee',
          onOpenStock: () => undefined,
          colorScheme: scheme,
        });
        await screen.findByRole('button', { name: /Quality pending/ });

        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );
  });

  describe('scan box', () => {
    const itemId = '0199b2a0-7c31-7abc-8def-550000000001';
    const item = { id: itemId, code: 'ITEM-1', name: 'Steel wire' };
    const lot: ScanReference = {
      kind: 'lot',
      lotId: '0199b2a0-7c31-7abc-8def-550000000002',
      item,
      code: 'A-1',
      originLotCode: null,
    };
    const unit: ScanReference = {
      kind: 'handling_unit',
      handlingUnitId: '0199b2a0-7c31-7abc-8def-550000000003',
      code: 'A-1',
      typeKey: 'pallet',
    };
    const variant: ScanReference = {
      kind: 'variant',
      item,
      variantId: '0199b2a0-7c31-7abc-8def-550000000004',
      gtin: '04012345678901',
    };
    const place: ScanReference = {
      kind: 'location',
      locationId: '0199b2a0-7c31-7abc-8def-550000000005',
      path: 'MAIN/A-01',
    };

    /** A home whose scan answers with the given references, and the box ready to take a code. */
    function renderScan(references: ScanReference[]) {
      const api = new MemoryInventoryReadApi();
      api.scan = (scanned) => Promise.resolve({ scanned, gs1Elements: null, references });
      const onOpenScanned = vi.fn();
      renderHome(api, undefined, { onOpenScanned });
      return { api, onOpenScanned };
    }

    function scanCode(code: string) {
      const box = screen.getByRole('textbox', { name: 'Scan a code' });
      fireEvent.change(box, { target: { value: code } });
      fireEvent.keyDown(box, { key: 'Enter' });
      return box;
    }

    it.each([
      ['unit', unit],
      ['lot', lot],
      ['item', variant],
      ['place', place],
    ])('#1767 TC1 opens what was scanned: a %s', async (_name, reference) => {
      const { onOpenScanned } = renderScan([reference]);

      scanCode('A-1');

      await waitFor(() => expect(onOpenScanned).toHaveBeenCalledExactlyOnceWith(reference));
    });

    it('#1767 TC1 opens only the last of two codes scanned in a row', async () => {
      const { api, onOpenScanned } = renderScan([]);
      const answers = new Map<string, (references: ScanReference[]) => void>();
      api.scan = (scanned) =>
        new Promise((resolve) => {
          answers.set(scanned, (references) => resolve({ scanned, gs1Elements: null, references }));
        });

      scanCode('FIRST');
      scanCode('LAST');
      answers.get('LAST')?.([unit]);
      await waitFor(() => expect(onOpenScanned).toHaveBeenCalledExactlyOnceWith(unit));
      answers.get('FIRST')?.([lot]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(onOpenScanned).toHaveBeenCalledOnce();
    });

    it('#1767 TC2 lets the person choose when a code matches more than one thing', async () => {
      const { onOpenScanned } = renderScan([lot, unit]);

      scanCode('A-1');

      expect(await screen.findByText('A-1 matches more than one thing. Choose one.')).toBeVisible();
      expect(onOpenScanned).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Lot A-1 · ITEM-1' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Unit A-1' }));
      expect(onOpenScanned).toHaveBeenCalledExactlyOnceWith(unit);
      expect(screen.queryByRole('button', { name: 'Unit A-1' })).toBeNull();
    });

    it('#1767 TC3 says when a code is unknown and keeps the focus in the box', async () => {
      const { onOpenScanned } = renderScan([]);

      const box = scanCode('NOPE');

      expect(await screen.findByRole('alert')).toHaveTextContent('Nothing matches NOPE.');
      expect(box).toHaveFocus();
      expect(box).toBeEnabled();
      expect(onOpenScanned).not.toHaveBeenCalled();
    });

    it('#1767 TC3 finds an item by its label only, not by a typed item code', async () => {
      const onOpenScanned = vi.fn();
      renderHome(new MemoryInventoryReadApi(), undefined, { onOpenScanned });

      const box = scanCode('ITEM-100');

      expect(await screen.findByRole('alert')).toHaveTextContent('Nothing matches ITEM-100.');
      expect(box).toHaveAccessibleDescription(
        "A unit or lot code, an item's GS1 label or a place's full path.",
      );
    });

    it('#1767 TC3 says when a label cannot be read', async () => {
      const { api } = renderScan([]);
      api.scan = () => Promise.resolve(null);

      scanCode('(01)12');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The code (01)12 cannot be read. Scan or type it again.',
      );
    });

    it('#1767 TC3 says which code could not be looked up', async () => {
      const { api } = renderScan([]);
      api.scan = () => Promise.reject(new Error('The scan service is down.'));
      scanCode('A-1');
      expect(
        await screen.findByText('The code A-1 could not be looked up. Scan it again.'),
      ).toBeVisible();
    });
  });

  describe('work tiles', () => {
    const board = {
      businessDate: '2026-12-20',
      linesInWindow: 9,
      fullyCovered: 5,
      coveredAfterInspection: 1,
      short: 3,
    };
    const requests = {
      boardSummary: () => Promise.resolve(board),
      board: () => Promise.resolve({ rows: [], nextPageToken: null }),
    };

    function putAwayApi() {
      const api = new MemoryInventoryReadApi();
      api.putAwayQueue = vi.fn(() =>
        Promise.resolve({
          rows: [],
          nextPageToken: null,
          counts: { released: 4, to_inspection: 2, qc_hold: 1 },
        }),
      );
      return api;
    }

    /** Counts of the sample, given the places named and whether a next page waits. */
    async function countsOf(placeCodes: string[][], nextPageToken: string | null) {
      const [template] = (
        await new MemoryStockCountApi().counts({ state: 'counting', pageSize: 1 })
      ).rows;
      if (!template) {
        throw new Error('The sample has no count in progress.');
      }
      const page: StockCountPage = {
        rows: placeCodes.map((codes, index) => ({
          ...template,
          stockCountId: `0199b2a0-7c31-7abc-8def-88${String(index).padStart(10, '0')}`,
          places: codes.map((code) => ({ id: `0199b2a0-7c31-7abc-8def-99${code}`, code })),
        })),
        nextPageToken,
      };
      return { counts: vi.fn(() => Promise.resolve(page)) };
    }

    it('INV-H3 TC1 shows the put-away count and its detail from one queue read', async () => {
      const api = putAwayApi();
      renderHome(api, undefined, { work: { onOpenPutAway: () => undefined } });

      const tile = await screen.findByRole('button', { name: /Waiting for put-away/ });

      expect(tile).toHaveTextContent('4');
      expect(tile).toHaveTextContent('2 to inspection · 1 on hold');
      expect(api.putAwayQueue).toHaveBeenCalledOnce();
    });

    it('INV-H3 TC2 shows what is ready to issue, and says what access a missing read needs', async () => {
      const { unmount } = renderHome(new MemoryInventoryReadApi(), undefined, {
        work: { requests, onOpenAllocation: () => undefined },
      });

      const tile = await screen.findByRole('button', { name: /Ready to issue/ });

      expect(tile).toHaveTextContent('5');
      expect(tile).toHaveTextContent('3 short in the next 7 days');
      unmount();
      renderHome(new MemoryInventoryReadApi(), undefined, {
        work: { onOpenAllocation: () => undefined },
      });
      expect(await screen.findByText('Needs access to material requests')).toBeVisible();
      expect(screen.getByText('Needs access to stock counts')).toBeVisible();
      expect(screen.queryByRole('button', { name: /Ready to issue/ })).toBeNull();
    });

    it('INV-H3 TC3 marks open counts with a plus when a next page waits and names two places', async () => {
      const { unmount } = renderHome(new MemoryInventoryReadApi(), undefined, {
        work: {
          counts: await countsOf(
            [
              ['A1', 'A2'],
              ['A2', 'B1'],
            ],
            'next',
          ),
          onOpenCounts: () => undefined,
        },
      });

      const tile = await screen.findByRole('button', { name: /Open counts/ });

      expect(tile).toHaveTextContent('2+');
      expect(tile).toHaveTextContent('A1, A2');
      unmount();
      renderHome(new MemoryInventoryReadApi(), undefined, {
        work: { counts: await countsOf([['A1']], null), onOpenCounts: () => undefined },
      });
      expect(await screen.findByRole('button', { name: /Open counts/ })).not.toHaveTextContent('+');
    });

    it('INV-H3 TC4 shows the transfer tile as a dash with its reason and no button', async () => {
      renderHome(new MemoryInventoryReadApi());

      expect(await screen.findByText('Transfers to approve')).toBeVisible();
      expect(screen.getByText('Transfer approval is not set up yet')).toBeVisible();
      expect(screen.queryByRole('button', { name: /Transfers to approve/ })).toBeNull();
    });

    it('INV-H3 TC5 shows the other tiles when one read fails', async () => {
      const failing = { counts: () => Promise.reject(new Error('The count service is down.')) };
      renderHome(putAwayApi(), undefined, {
        work: {
          requests,
          counts: failing,
          onOpenPutAway: () => undefined,
          onOpenCounts: () => undefined,
        },
      });

      expect(await screen.findByText('Could not load')).toBeVisible();
      expect(screen.queryByRole('button', { name: /Open counts/ })).toBeNull();
      expect(screen.getByRole('button', { name: /Waiting for put-away/ })).toHaveTextContent('4');
      expect(screen.getByText('Ready to issue').parentElement).toHaveTextContent('5');
    });

    it('INV-H3 TC6 opens put-away, allocation and counts from their tiles, once each', async () => {
      const onOpenPutAway = vi.fn();
      const onOpenAllocation = vi.fn();
      const onOpenCounts = vi.fn();
      renderHome(new MemoryInventoryReadApi(), undefined, {
        work: {
          requests,
          counts: await countsOf([['A1']], null),
          onOpenPutAway,
          onOpenAllocation,
          onOpenCounts,
        },
      });

      fireEvent.click(await screen.findByRole('button', { name: /Waiting for put-away/ }));
      fireEvent.click(await screen.findByRole('button', { name: /Ready to issue/ }));
      fireEvent.click(await screen.findByRole('button', { name: /Open counts/ }));

      expect(onOpenPutAway).toHaveBeenCalledOnce();
      expect(onOpenAllocation).toHaveBeenCalledOnce();
      expect(onOpenCounts).toHaveBeenCalledOnce();
    });

    it.each(['light', 'dark'] as const)(
      'INV-H3 TC7 has no axe violations in %s and no work tile is named Available',
      async (scheme) => {
        const { container } = renderHome(putAwayApi(), undefined, {
          personName: 'Sam Lee',
          colorScheme: scheme,
          work: {
            requests,
            counts: await countsOf([['A1']], null),
            onOpenPutAway: () => undefined,
            onOpenAllocation: () => undefined,
            onOpenCounts: () => undefined,
          },
        });
        await screen.findByRole('button', { name: /Open counts/ });
        await screen.findByRole('button', { name: /Quality pending/ });

        const tileNames = screen
          .getAllByRole('button')
          .filter(
            (button) =>
              !stateCard().contains(button) &&
              !screen.getByRole('region', { name: 'Watch out' }).contains(button) &&
              !screen.getByRole('region', { name: 'Next up' }).contains(button),
          )
          .map((button) => button.textContent ?? '');
        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(tileNames).toHaveLength(3);
        expect(tileNames.join(' ')).not.toContain('Available');
        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );
  });

  describe('next up', () => {
    const nothingWaiting = { released: 0, to_inspection: 0, qc_hold: 0 };

    function nextUp() {
      return screen.getByRole('region', { name: 'Next up' });
    }

    /** The first cells of each row: when it is due, the kind of work and what it is for. */
    async function rowsShown() {
      const table = await within(nextUp()).findByRole('table', { name: 'Work in order' });
      return within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .slice(0, 3)
            .map((cell) => cell.textContent),
        );
    }

    async function requestLine(change: Partial<AllocationBoardRow>): Promise<AllocationBoardRow> {
      const { rows } = await new MemoryMaterialRequestApi().board({ window: 'all', pageSize: 1 });
      const [template] = rows;
      if (!template) {
        throw new Error('The sample has no open request line.');
      }
      return {
        ...template,
        forDocument: null,
        allocated: { value: '0', unit: template.need.unit },
        ...change,
      };
    }

    function requestsWith(rows: AllocationBoardRow[]) {
      const board = vi.fn(() => Promise.resolve({ rows, nextPageToken: null }));
      const { boardSummary } = MemoryMaterialRequestApi.prototype;
      return { board, boardSummary: boardSummary.bind(new MemoryMaterialRequestApi()) };
    }

    function waitingRow(code: string, lastMovementAt: string): PutAwayQueueRow {
      return {
        kind: 'handling_unit',
        rowKey: `handling_unit:${code}`,
        bucket: 'released',
        location: { id: '0199b2a0-7c31-7abc-8def-440000000001', code: 'RCV-1', path: 'RCV/RCV-1' },
        contents: [
          {
            item: {
              id: '0199b2a0-7c31-7abc-8def-440000000002',
              code: 'ITEM-1',
              name: 'Steel wire',
            },
            lot: null,
            quantity: { value: '5', unit: 'KGM' },
          },
        ],
        contentsMore: 0,
        lastMovementAt,
        handlingUnit: { id: '0199b2a0-7c31-7abc-8def-440000000003', code, typeKey: 'pallet' },
        unitCount: 1,
      };
    }

    /** A queue whose pages hold the given rows, one array per page. */
    function queueOf(...pages: PutAwayQueueRow[][]) {
      const api = new MemoryInventoryReadApi();
      api.putAwayQueue = vi.fn(({ pageToken }: { pageToken?: string }) => {
        const page = Number(pageToken ?? 0);
        return Promise.resolve({
          rows: pages[page] ?? [],
          nextPageToken: page + 1 < pages.length ? String(page + 1) : null,
          counts: { ...nothingWaiting, released: pages.flat().length },
        });
      });
      return api;
    }

    async function countNumbered(number: string) {
      const { rows } = await new MemoryStockCountApi().counts({ state: 'counting', pageSize: 1 });
      return {
        counts: ({ state }: { state?: string }) =>
          Promise.resolve({
            rows: state === 'counting' ? rows.map((row) => ({ ...row, number })) : [],
            nextPageToken: null,
          }),
      };
    }

    const requestId = '0199b2a0-7c31-7abc-8def-440000000010';

    async function renderAllKinds(options: Parameters<typeof renderHome>[2] = {}) {
      const requests = requestsWith([
        await requestLine({
          materialRequestId: '0199b2a0-7c31-7abc-8def-440000000011',
          number: 'MR-LATER',
          neededBy: '2026-12-24',
        }),
        await requestLine({
          materialRequestId: requestId,
          number: 'MR-TODAY',
          neededBy: '2026-12-20',
          allocated: { value: '1', unit: 'MTR' },
        }),
        await requestLine({
          materialRequestId: requestId,
          number: 'MR-TODAY',
          neededBy: '2026-12-22',
        }),
        await requestLine({
          materialRequestId: requestId,
          number: 'MR-TODAY',
          neededBy: '2026-12-19',
          need: { value: '0', unit: 'MTR' },
        }),
      ]);
      const api = queueOf(
        [waitingRow('PAL-NEW', '2026-12-20T06:00:00.000Z')],
        [waitingRow('PAL-OLD', '2026-12-19T06:00:00.000Z')],
      );
      const onStartPick = vi.fn();
      const onOpenPutAway = vi.fn();
      const onOpenCount = vi.fn();
      const view = renderHome(api, undefined, {
        ...options,
        work: {
          requests,
          counts: await countNumbered('SC-1'),
          onStartPick,
          onOpenPutAway,
          onOpenCount,
          ...options.work,
        },
      });
      return { ...view, onStartPick, onOpenPutAway, onOpenCount };
    }

    it('#1769 TC1 orders the work: open requests by date, then put-away by age, then counts', async () => {
      await renderAllKinds();

      expect(await rowsShown()).toEqual([
        ['20 Dec 2026', 'Issue', 'MR-TODAY'],
        ['24 Dec 2026', 'Issue', 'MR-LATER'],
        [expect.stringMatching(/^Since .*19 Dec/), 'Put-away', 'PAL-OLD'],
        [expect.stringMatching(/^Since .*20 Dec/), 'Put-away', 'PAL-NEW'],
        [expect.stringMatching(/^Since /), 'Count', 'SC-1'],
      ]);
      expect(within(nextUp()).getByText('Lines: 2')).toBeVisible();
    });

    it('#1769 TC1 shows the ten next and says how many more wait', async () => {
      const rows = Array.from({ length: 12 }, (_, index) =>
        waitingRow(`PAL-${index}`, '2026-12-19T06:00:00.000Z'),
      );
      renderHome(queueOf(rows));

      expect(await rowsShown()).toHaveLength(10);
      expect(within(nextUp()).getByText('More waiting: 2')).toBeVisible();
    });

    it('#1769 TC1 marks the number of further rows when more counts wait on a next page', async () => {
      const { rows } = await new MemoryStockCountApi().counts({ state: 'counting', pageSize: 1 });
      const elevenCounts = Array.from({ length: 11 }, (_, index) =>
        rows.map((row) => ({
          ...row,
          stockCountId: `0199b2a0-7c31-7abc-8def-45${String(index).padStart(10, '0')}`,
        })),
      ).flat();
      const elevenUnits = Array.from({ length: 11 }, (_, index) =>
        waitingRow(`PAL-${index}`, '2026-12-19T06:00:00.000Z'),
      );
      renderHome(queueOf(elevenUnits), undefined, {
        work: {
          counts: { counts: () => Promise.resolve({ rows: elevenCounts, nextPageToken: 'next' }) },
        },
      });

      expect(await within(nextUp()).findByText('More waiting: 12+')).toBeVisible();
      fireEvent.click(within(nextUp()).getByRole('tab', { name: 'Put-away' }));
      expect(within(nextUp()).getByText('More waiting: 1')).toBeVisible();
    });

    it('#1769 TC2 starts a pick only on a request that stock is held for', async () => {
      const { onStartPick } = await renderAllKinds();

      fireEvent.click(await screen.findByRole('button', { name: 'Start pick MR-TODAY' }));

      expect(onStartPick).toHaveBeenCalledExactlyOnceWith(requestId);
      expect(screen.queryByRole('button', { name: 'Start pick MR-LATER' })).toBeNull();
    });

    it('#1769 TC2 opens put-away and a count from their rows', async () => {
      const { onOpenPutAway, onOpenCount } = await renderAllKinds();
      const { rows: sampleCounts } = await new MemoryStockCountApi().counts({
        state: 'counting',
        pageSize: 1,
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Open put-away of PAL-OLD' }));
      fireEvent.click(screen.getByRole('button', { name: 'Open SC-1' }));

      expect(onOpenPutAway).toHaveBeenCalledOnce();
      expect(onOpenCount).toHaveBeenCalledExactlyOnceWith(sampleCounts[0]?.stockCountId);
    });

    it('#1769 TC3 filters by kind', async () => {
      await renderAllKinds();
      await rowsShown();

      fireEvent.click(within(nextUp()).getByRole('tab', { name: 'Put-away' }));

      expect((await rowsShown()).map(([, , subject]) => subject)).toEqual(['PAL-OLD', 'PAL-NEW']);
    });

    it('#1769 TC3 says so when no work of the chosen kind waits', async () => {
      renderHome(queueOf([waitingRow('PAL-1', '2026-12-19T06:00:00.000Z')]), undefined, {
        work: { requests: requestsWith([]) },
      });
      await rowsShown();

      fireEvent.click(within(nextUp()).getByRole('tab', { name: 'Issue' }));

      expect(within(nextUp()).getByText('No work of this kind is waiting')).toBeVisible();
    });

    it('#1769 TC4 shows what it could read and says what is missing', async () => {
      const requests = requestsWith([]);
      requests.board.mockRejectedValue(new Error('The board service is down.'));
      await renderAllKinds({ work: { requests } });

      expect((await rowsShown()).map(([, , subject]) => subject)).toEqual([
        'PAL-OLD',
        'PAL-NEW',
        'SC-1',
      ]);
      expect(
        within(nextUp()).getByText('The material requests could not be loaded.'),
      ).toBeVisible();
    });

    it('#1769 TC4 names the access it needs, and claims no empty list without it', async () => {
      renderHome(queueOf([]));

      expect(
        await within(nextUp()).findByText(
          'Issue work is left out: it needs access to material requests.',
        ),
      ).toBeVisible();
      expect(
        within(nextUp()).getByText('Counts are left out: they need access to stock counts.'),
      ).toBeVisible();
      expect(within(nextUp()).queryByText('No work is waiting')).toBeNull();
    });

    it('#1769 TC5 says that nobody is assigned', async () => {
      await renderAllKinds();
      await rowsShown();

      expect(
        within(nextUp()).getByRole('columnheader', { name: 'Assigned' }),
      ).toHaveAccessibleDescription(/^Nobody is assigned: .* nothing can be started here\.$/);
      const later = within(nextUp()).getByRole('row', { name: /MR-LATER/ });
      expect(within(later).getAllByRole('cell').at(-1)).toHaveTextContent('—');
      expect(
        within(nextUp()).getByRole('columnheader', { name: 'Action' }),
      ).toHaveAccessibleDescription(/^Nobody is assigned: .* nothing can be started here\.$/);
    });

    it.each(['light', 'dark'] as const)('#1769 has no axe violations in %s', async (scheme) => {
      const { container } = await renderAllKinds({ colorScheme: scheme });
      await rowsShown();
      await screen.findByRole('button', { name: /Quality pending/ });

      const results = await axe.run(container, { resultTypes: ['violations'] });

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    });
  });

  describe('watch out', () => {
    function watchOut() {
      return screen.getByRole('region', { name: 'Watch out' });
    }

    function putAwayWith(qcHold: number) {
      const api = new MemoryInventoryReadApi();
      api.putAwayQueue = vi.fn(() =>
        Promise.resolve({
          rows: [],
          nextPageToken: null,
          counts: { released: 0, to_inspection: 0, qc_hold: qcHold },
        }),
      );
      return api;
    }

    /** Counts in review with the given numbers; the other states answer with none. */
    async function reviewOf(numbers: string[], nextPageToken: string | null = null) {
      const [template] = (
        await new MemoryStockCountApi().counts({ state: 'counting', pageSize: 1 })
      ).rows;
      if (!template) {
        throw new Error('The sample has no count in progress.');
      }
      const rows = numbers.map((number, index) => ({
        ...template,
        number,
        state: 'review' as const,
        stockCountId: `0199b2a0-7c31-7abc-8def-66${String(index).padStart(10, '0')}`,
      }));
      return {
        counts: vi.fn(({ state }: { state?: string }) =>
          Promise.resolve({ rows: state === 'review' ? rows : [], nextPageToken }),
        ),
      };
    }

    it('INV-H4 TC1 warns of pallets on quality hold and opens put-away from the alert', async () => {
      const onOpenPutAway = vi.fn();
      renderHome(putAwayWith(2), undefined, { work: { onOpenPutAway } });

      const alert = await within(watchOut()).findByText(
        '2 received pallets or lines are on quality hold',
      );
      fireEvent.click(within(watchOut()).getByRole('button', { name: 'Open put-away' }));

      expect(alert).toBeVisible();
      expect(onOpenPutAway).toHaveBeenCalledOnce();
    });

    it('INV-H4 TC2 names three counts in review, then how many more wait', async () => {
      const onOpenCounts = vi.fn();
      const { unmount } = renderHome(putAwayWith(0), undefined, {
        work: { counts: await reviewOf(['C-1', 'C-2', 'C-3']), onOpenCounts },
      });

      expect(
        await within(watchOut()).findByText('Waiting for review: C-1, C-2, C-3'),
      ).toBeVisible();
      fireEvent.click(within(watchOut()).getByRole('button', { name: 'Open stock counts' }));
      expect(onOpenCounts).toHaveBeenCalledOnce();
      unmount();
      renderHome(putAwayWith(0), undefined, {
        work: { counts: await reviewOf(['C-1', 'C-2', 'C-3', 'C-4']) },
      });
      expect(
        await within(watchOut()).findByText('Waiting for review: C-1, C-2, C-3, +1'),
      ).toBeVisible();
    });

    it('INV-H4 TC3 says nothing needs a look when no read finds anything', async () => {
      renderHome(putAwayWith(0), undefined, { work: { counts: await reviewOf([]) } });

      expect(await within(watchOut()).findByText('Nothing needs a look right now.')).toBeVisible();
      expect(within(watchOut()).queryByRole('button')).toBeNull();
    });

    it('INV-H4 TC3 does not claim all is well after a read failed', async () => {
      const failing = { counts: () => Promise.reject(new Error('The count service is down.')) };
      renderHome(putAwayWith(0), undefined, { work: { counts: failing } });

      expect(
        await within(watchOut()).findByText('Some alerts could not be checked.'),
      ).toBeVisible();
      expect(within(watchOut()).queryByText('Nothing needs a look right now.')).toBeNull();
    });

    it('INV-H4 TC3 does not claim all is well when counts cannot be read for lack of access', async () => {
      renderHome(putAwayWith(0));

      await screen.findByText('Needs access to stock counts');
      await screen.findByRole('button', { name: /Quality pending/ });
      expect(within(watchOut()).queryByText('Nothing needs a look right now.')).toBeNull();
    });

    it('INV-H4 TC2 marks more counts in review when another page waits', async () => {
      renderHome(putAwayWith(0), undefined, {
        work: { counts: await reviewOf(['C-1', 'C-2', 'C-3', 'C-4'], 'next') },
      });

      expect(
        await within(watchOut()).findByText('Waiting for review: C-1, C-2, C-3, +1+'),
      ).toBeVisible();
    });

    /** A home whose places fill up: each code with its units of ten, and how many there are in all. */
    async function renderFillingUp(places: [string, number][], placeCount = places.length) {
      const api = putAwayWith(1);
      api.nearlyFullPlaces = () =>
        Promise.resolve({
          nearlyFullPercent: 80,
          placeCount,
          places: places.map(([code, used], index) => ({
            id: `0199b2a0-7c31-7abc-8def-33${String(index).padStart(10, '0')}`,
            code,
            path: `MAIN/${code}`,
            used,
            capacityUnits: 10,
          })),
        });
      return renderHome(api, undefined, { work: { counts: await reviewOf([]) } });
    }

    it('#1774 TC1 names the full places with their units and capacity', async () => {
      await renderFillingUp([
        ['A-01', 10],
        ['B-02', 9],
      ]);

      expect(
        await within(watchOut()).findByText('Nearly full: A-01 (10 of 10), B-02 (9 of 10)'),
      ).toBeVisible();
    });

    it('#1774 TC1 names three places and says how many more fill up', async () => {
      await renderFillingUp(
        [
          ['A-01', 10],
          ['B-02', 9],
          ['C-03', 8],
          ['D-04', 8],
        ],
        14,
      );

      expect(
        await within(watchOut()).findByText(
          'Nearly full: A-01 (10 of 10), B-02 (9 of 10), C-03 (8 of 10), +11',
        ),
      ).toBeVisible();
    });

    it('#1774 TC2 stays quiet without a limit', async () => {
      renderHome(putAwayWith(0), undefined, { work: { counts: await reviewOf([]) } });

      expect(await within(watchOut()).findByText('Nothing needs a look right now.')).toBeVisible();
      expect(within(watchOut()).queryByText(/Nearly full/)).toBeNull();
    });

    it('#1774 TC3 keeps the other alerts when the places cannot be read', async () => {
      const api = putAwayWith(2);
      api.nearlyFullPlaces = () => Promise.reject(new Error('The place service is down.'));
      renderHome(api, undefined, { work: { counts: await reviewOf([]) } });

      expect(
        await within(watchOut()).findByText('Some alerts could not be checked.'),
      ).toBeVisible();
      expect(
        within(watchOut()).getByText('2 received pallets or lines are on quality hold'),
      ).toBeVisible();
    });

    it.each(['light', 'dark'] as const)(
      'INV-H4 TC5 reads the put-away queue once and has no axe violations in %s',
      async (scheme) => {
        const api = putAwayWith(2);
        api.nearlyFullPlaces = () =>
          Promise.resolve({
            nearlyFullPercent: 80,
            placeCount: 1,
            places: [
              {
                id: '0199b2a0-7c31-7abc-8def-330000000001',
                code: 'A-01',
                path: 'MAIN/A-01',
                used: 9,
                capacityUnits: 10,
              },
            ],
          });
        const { container } = renderHome(api, undefined, {
          colorScheme: scheme,
          work: {
            counts: await reviewOf(['C-1']),
            onOpenPutAway: () => undefined,
            onOpenCounts: () => undefined,
          },
        });
        await within(watchOut()).findByText('Waiting for review: C-1');
        await within(watchOut()).findByText('Nearly full: A-01 (9 of 10)');
        await screen.findByRole('button', { name: /Quality pending/ });

        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(api.putAwayQueue).toHaveBeenCalledOnce();
        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );
  });
});
