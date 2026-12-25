import axe from 'axe-core';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboundSummary } from '@loomtiq/contracts';
import {
  InboundBoard,
  MemoryPurchasingReadApi,
  NO_ACCESS,
  type InboundBoardProps,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const summary: InboundSummary = {
  businessDate: '2026-12-20',
  expectedToday: 7,
  overdue: 2,
  unloading: 3,
  openGoodsReceipts: 5,
  openWithDiscrepancies: 2,
  unloadingAverageMinutes: 42,
  activeTotal: 20,
  nextSevenDaysTotal: 9,
};

afterEach(cleanup);

function apiWith(value: InboundSummary) {
  const api = new MemoryPurchasingReadApi();
  vi.spyOn(api, 'inboundSummary').mockResolvedValue(value);
  return api;
}

function renderBoard(api: MemoryPurchasingReadApi, props: Partial<InboundBoardProps> = {}) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <InboundBoard api={api} onOpenRow={vi.fn()} {...props} />
    </UiKitProvider>,
  );
}

/** The tiles row: the grid around the Expected today tile, whose label is unique on the board. */
function tilesRow(): HTMLElement {
  const row = screen.getByText('Expected today').parentElement?.parentElement;
  if (!row) {
    throw new Error('The tiles were not found.');
  }
  return row;
}

function tileLabels(): string[] {
  return Array.from(tilesRow().children).map((tile) => tile.firstElementChild?.textContent ?? '');
}

function tileOf(label: string): HTMLElement {
  const tile = within(tilesRow()).getByText(label).parentElement;
  if (!tile) {
    throw new Error(`The ${label} tile was not found.`);
  }
  return tile;
}

describe('inbound tiles', () => {
  it('#749 TC1 shows the six tiles with the summary values and details', async () => {
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.resolve(4),
      awaitingPutAway: () => Promise.resolve(128),
    });

    expect(await screen.findByText('2 overdue')).toBeInTheDocument();
    const expectedToday = tileOf('Expected today');
    expect(within(expectedToday).getByText('7')).toBeInTheDocument();
    const unloading = tileOf('Unloading');
    expect(within(unloading).getByText('3')).toBeInTheDocument();
    expect(within(unloading).getByText('avg 42 min elapsed')).toBeInTheDocument();
    const open = tileOf('Goods receipts open');
    expect(within(open).getByText('5')).toBeInTheDocument();
    expect(within(open).getByText('2 with discrepancies')).toBeInTheDocument();
    expect(tilesRow().children).toHaveLength(6);
    expect(tileLabels()).toEqual([
      'Expected today',
      'At gate',
      'Unloading',
      'Goods receipts open',
      'Awaiting put-away',
      'Posting issues',
    ]);
  });

  it('#749 TC2 shows the gate and put-away counts from the ports', async () => {
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.resolve(4),
      awaitingPutAway: () => Promise.resolve(128),
    });

    expect(await within(tileOf('At gate')).findByText('4')).toBeInTheDocument();
    expect(within(tileOf('At gate')).getByText('vehicles on site')).toBeInTheDocument();
    expect(await within(tileOf('Awaiting put-away')).findByText('128')).toBeInTheDocument();
    expect(within(tileOf('Awaiting put-away')).getByText('units')).toBeInTheDocument();
  });

  it('#749 TC2 says "Not connected yet" on a tile whose port the host did not give', async () => {
    renderBoard(apiWith(summary));

    expect(await screen.findByText('2 overdue')).toBeInTheDocument();
    expect(within(tileOf('At gate')).getByText('Not connected yet')).toBeInTheDocument();
    expect(within(tileOf('Awaiting put-away')).getByText('Not connected yet')).toBeInTheDocument();
  });

  it('#749 TC3 a failed gate port only marks the At gate tile', async () => {
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.reject(new Error('The gate is down.')),
      awaitingPutAway: () => Promise.resolve(9),
    });

    expect(await within(tileOf('At gate')).findByText('Could not be loaded')).toBeInTheDocument();
    expect(await within(tileOf('Awaiting put-away')).findByText('9')).toBeInTheDocument();
    expect(within(tileOf('Expected today')).getByText('7')).toBeInTheDocument();
    expect(within(tileOf('Unloading')).getByText('3')).toBeInTheDocument();
  });

  it('#749 TC3 a failed summary leaves the port tiles showing their counts', async () => {
    const api = new MemoryPurchasingReadApi();
    vi.spyOn(api, 'inboundSummary').mockRejectedValue(new Error('The service is down.'));
    renderBoard(api, { vehiclesOnSite: () => Promise.resolve(4) });

    expect(await within(tileOf('Expected today')).findByText('Could not be loaded')).toBeVisible();
    expect(within(tileOf('Unloading')).getByText('Could not be loaded')).toBeVisible();
    expect(within(tileOf('Goods receipts open')).getByText('Could not be loaded')).toBeVisible();
    expect(await within(tileOf('At gate')).findByText('4')).toBeInTheDocument();
  });

  it('#749 TC4 INB-F1 TC2 the Posting issues tile is a slot with no number', async () => {
    renderBoard(apiWith(summary));
    await screen.findByText('2 overdue');

    const postingIssuesTile = tileOf('Posting issues');
    expect(within(postingIssuesTile).getByText('—')).toBeInTheDocument();
    expect(within(postingIssuesTile).getByText('No connected system yet')).toBeInTheDocument();
    expect(within(postingIssuesTile).queryByRole('button')).not.toBeInTheDocument();
  });

  it('#1753 TC1 shows the figures of the connected system and opens its runs', async () => {
    const onOpenPostings = vi.fn();
    renderBoard(apiWith(summary), {
      postings: { kind: 'ready', backlog: { failed: 3, pending: 5 } },
      onOpenPostings,
    });

    const tile = tileOf('Posting issues');
    expect(within(tile).getByText('3')).toBeInTheDocument();
    expect(within(tile).getByText('3 failed, 5 waiting')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Posting issues/ }));
    expect(onOpenPostings).toHaveBeenCalledTimes(1);
  });

  it('#1753 TC2 says when nothing is connected', () => {
    renderBoard(apiWith(summary), {
      postings: { kind: 'not_connected' },
      onOpenPostings: vi.fn(),
    });

    const tile = tileOf('Posting issues');
    expect(within(tile).getByText('No connected system yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Posting issues/ })).not.toBeInTheDocument();
  });

  it('#1753 TC3 never shows a zero for no access', () => {
    renderBoard(apiWith(summary), { postings: { kind: 'no_access' }, onOpenPostings: vi.fn() });

    const tile = tileOf('Posting issues');
    expect(within(tile).getByText('You do not have access to this figure')).toBeInTheDocument();
    expect(within(tile).getByText('—')).toBeInTheDocument();
    expect(within(tile).queryByText('0')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Posting issues/ })).not.toBeInTheDocument();
  });

  it('#1753 TC4 offers a retry when the figures could not be read', async () => {
    const onRetry = vi.fn();
    const onOpenPostings = vi.fn();
    renderBoard(apiWith(summary), { postings: { kind: 'failed', onRetry }, onOpenPostings });

    const tile = tileOf('Posting issues');
    expect(within(tile).getByText('Could not be loaded. Try again')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Posting issues/ }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onOpenPostings).not.toHaveBeenCalled();
  });

  it('#1753 TC4 shows no figure and opens nothing while it loads', async () => {
    const onOpenPostings = vi.fn();
    renderBoard(apiWith(summary), { postings: { kind: 'loading' }, onOpenPostings });

    const tile = tileOf('Posting issues');
    expect(within(tile).getByText('Loading')).toBeInTheDocument();
    expect(within(tile).getByText('—')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Posting issues/ }));
    expect(onOpenPostings).not.toHaveBeenCalled();
  });

  it('#749 TC5 the At gate and Awaiting put-away tiles open the gate and the put-away queue', async () => {
    const onOpenGate = vi.fn();
    const onOpenPutAway = vi.fn();
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.resolve(4),
      awaitingPutAway: () => Promise.resolve(128),
      onOpenGate,
      onOpenPutAway,
    });
    await screen.findByText('128');

    await userEvent.click(screen.getByRole('button', { name: /At gate/ }));
    await userEvent.click(screen.getByRole('button', { name: /Awaiting put-away/ }));

    expect(onOpenGate).toHaveBeenCalledTimes(1);
    expect(onOpenPutAway).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Expected today/ })).not.toBeInTheDocument();
  });

  it('#749 TC5 a failed gate port still opens the gate, and a tile with no source is no link', async () => {
    const onOpenGate = vi.fn();
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.reject(new Error('The gate is down.')),
      onOpenGate,
    });

    expect(await within(tileOf('At gate')).findByText('Could not be loaded')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /At gate/ }));

    expect(onOpenGate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Awaiting put-away/ })).not.toBeInTheDocument();
  });

  it('#794 a no-access At gate tile says so, shows a dash, is no link and leaves the other tile alone', async () => {
    const onOpenGate = () => undefined;
    renderBoard(apiWith(summary), {
      vehiclesOnSite: NO_ACCESS,
      awaitingPutAway: () => Promise.resolve(9),
      onOpenGate,
    });

    const tile = tileOf('At gate');
    expect(
      await within(tile).findByText('You do not have access to this figure'),
    ).toBeInTheDocument();
    expect(within(tile).getByText('—')).toBeInTheDocument();
    expect(within(tile).queryByText('Not connected yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /At gate/ })).not.toBeInTheDocument();
    expect(await within(tileOf('Awaiting put-away')).findByText('9')).toBeInTheDocument();
  });

  it('#794 a no-access Awaiting put-away tile says so, shows a dash, is no link and leaves the other tile alone', async () => {
    const onOpenPutAway = () => undefined;
    renderBoard(apiWith(summary), {
      vehiclesOnSite: () => Promise.resolve(4),
      awaitingPutAway: NO_ACCESS,
      onOpenPutAway,
    });

    const tile = tileOf('Awaiting put-away');
    expect(
      await within(tile).findByText('You do not have access to this figure'),
    ).toBeInTheDocument();
    expect(within(tile).getByText('—')).toBeInTheDocument();
    expect(within(tile).queryByText('Not connected yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Awaiting put-away/ })).not.toBeInTheDocument();
    expect(await within(tileOf('At gate')).findByText('4')).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    '#794 TC3 has no axe violations in %s with both no-access tiles',
    async (scheme) => {
      const { container } = render(
        <UiKitProvider timeZone="UTC" colorScheme={scheme}>
          <InboundBoard
            api={apiWith(summary)}
            onOpenRow={vi.fn()}
            vehiclesOnSite={NO_ACCESS}
            awaitingPutAway={NO_ACCESS}
          />
        </UiKitProvider>,
      );
      await screen.findByText('2 overdue');

      expect(screen.getAllByText('You do not have access to this figure')).toHaveLength(2);
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it('#749 TC6 shows no detail line on Unloading when there is no average', async () => {
    renderBoard(apiWith({ ...summary, unloadingAverageMinutes: null }));

    expect(await screen.findByText('2 overdue')).toBeInTheDocument();
    expect(screen.queryByText(/min elapsed/)).not.toBeInTheDocument();
    expect(within(tileOf('Unloading')).getByText('3')).toBeInTheDocument();
  });

  it('#749 TC1 draws the discrepancy detail red only when there are discrepancies', async () => {
    const none = renderBoard(apiWith({ ...summary, openWithDiscrepancies: 0 }));
    const plainWithNone = await none.findByText('2 overdue');
    const zero = await none.findByText('0 with discrepancies');
    expect(getComputedStyle(zero).color).toBe(getComputedStyle(plainWithNone).color);
    none.unmount();

    const some = renderBoard(apiWith(summary));
    const plainWithSome = await some.findByText('2 overdue');
    const red = await some.findByText('2 with discrepancies');
    expect(getComputedStyle(red).color).not.toBe(getComputedStyle(plainWithSome).color);
  });
});
