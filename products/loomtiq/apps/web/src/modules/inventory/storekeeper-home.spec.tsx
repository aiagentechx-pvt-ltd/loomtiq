import { fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { StockCountPage, StockLine, StockStateLabel } from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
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
    colorScheme = 'light',
    work = {},
  }: {
    personName?: string;
    onOpenStock?: () => void;
    colorScheme?: UiKitProviderProps['colorScheme'];
    work?: Pick<
      StorekeeperHomeProps,
      'onOpenPutAway' | 'requests' | 'onOpenAllocation' | 'counts' | 'onOpenCounts'
    >;
  } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <StorekeeperHome
        api={api}
        onOpenState={onOpenState}
        onOpenStock={onOpenStock}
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

    it('INV-H1 TC2 turns the scan box off and names its reason', async () => {
      renderHome(await stockOf([]));

      const scan = await screen.findByRole('textbox', { name: 'Scan a code' });

      expect(scan).toBeDisabled();
      expect(scan).toHaveAccessibleDescription('Looking up by scan is not built yet');
    });

    it('INV-H1 TC3 shows the Next up and Watch out slot cards with their reasons', async () => {
      renderHome(new MemoryInventoryReadApi());

      const nextUp = await screen.findByRole('region', { name: 'Next up' });
      const taskType = within(nextUp).getByRole('combobox', { name: 'Task type' });

      expect(taskType).toBeDisabled();
      expect(taskType).toHaveAccessibleDescription('Task lists are not set up yet');
      expect(within(nextUp).getByText('All')).toBeInTheDocument();
      expect(within(nextUp).getByText('No task list yet')).toBeVisible();
      expect(
        within(screen.getByRole('region', { name: 'Watch out' })).getByText(
          'Alerts are not set up yet',
        ),
      ).toBeVisible();
    });

    it('INV-H1 TC3 keeps the slot cards when the summary cannot be read', async () => {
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

  describe('work tiles', () => {
    const board = {
      businessDate: '2026-12-20',
      linesInWindow: 9,
      fullyCovered: 5,
      coveredAfterInspection: 1,
      short: 3,
    };
    const requests = { boardSummary: () => Promise.resolve(board) };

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
          .filter((button) => !stateCard().contains(button))
          .map((button) => button.textContent ?? '');
        const results = await axe.run(container, { resultTypes: ['violations'] });

        expect(tileNames).toHaveLength(3);
        expect(tileNames.join(' ')).not.toContain('Available');
        expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
      },
    );
  });
});
