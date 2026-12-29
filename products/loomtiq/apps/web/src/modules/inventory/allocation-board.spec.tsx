import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AllocationBoard,
  InventoryCommandFailure,
  MemoryMaterialRequestApi,
  materialRequestSample,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const firstRequest = materialRequestSample.requests[0];
const commandId = '0199b2a0-7c31-7abc-8def-990000000001';

function renderBoard(api: MaterialRequestApi, canAllocate = false) {
  return render(
    <UiKitProvider>
      <AllocationBoard
        api={api}
        issueHref={(id) => `/issue/${id}`}
        canAllocate={canAllocate}
        canRelease={canAllocate}
      />
    </UiKitProvider>,
  );
}

async function boardRow(text: string) {
  const table = await screen.findByRole('table', { name: 'Allocation board' });
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes(text));
  if (!row) {
    throw new Error(`No board row holds ${text}.`);
  }
  return row;
}

/** The status chip in a row that carries the text; its class names say its tone (Q7). */
function chipOf(row: HTMLElement, text: string): Element {
  const chip = within(row).getByText(text).closest('.lq-status-chip');
  if (chip === null) throw new Error(`"${text}" is not in a status chip.`);
  return chip;
}

describe('AllocationBoard demand card', () => {
  it('#823 TC1 titles the card and names the four parts in the legend', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    await boardRow('MR-1 · ORD-1');

    const card = screen.getByRole('region', { name: 'Demand vs. supply' });
    const legend = within(card).getByRole('list', { name: /legend/i });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Allocated', 'Available to allocate', 'Waiting on inspection or put-away', 'Gap']);
  });

  it('#823 TC3 says each coverage kind in a chip and keeps Issue on the allocated row', async () => {
    const api = new MemoryMaterialRequestApi();
    await api.allocate({
      commandId,
      businessDate: '2026-12-11',
      requestLineIds: [firstRequest.lines[0].lineId],
    });
    renderBoard(api);

    const allocated = await boardRow('MR-1 · ORD-1');
    expect(chipOf(allocated, 'Allocated').className).toMatch(/processing/);
    expect(within(allocated).getByRole('link', { name: 'Issue' })).toBeInTheDocument();
    const canAllocate = await boardRow('ITEM-B Item B2 PCE');
    expect(chipOf(canAllocate, 'Can allocate 2 PCE').className).not.toMatch(
      /processing|warning|error/,
    );
    const waiting = await boardRow('ITEM-B Item B5 PCE');
    expect(chipOf(waiting, 'Waiting on inspection or put-away').className).toMatch(/warning/);
    const short = await boardRow('ITEM-A Item A30 m');
    expect(chipOf(short, 'Short 24 m').className).toMatch(/error/);
    expect(within(short).queryByRole('link', { name: 'Issue' })).toBeNull();
  });

  it('#823 TC4 shows a dash for the allocation policy and a note under the table', async () => {
    renderBoard(new MemoryMaterialRequestApi());

    const row = await boardRow('MR-1 · ORD-1');
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    const policyCell = within(row).getAllByRole('cell')[headers.indexOf('Allocation policy')];
    expect(policyCell).toHaveTextContent('—');
    expect(
      screen.getByText('The allocation policy of each line is not shown yet.'),
    ).toBeInTheDocument();
  });

  it('#823 TC5 marks a ticked row selected and a clear row not', async () => {
    renderBoard(new MemoryMaterialRequestApi(), true);

    const row = await boardRow('ITEM-A Item A30 m');
    expect(row).toHaveAttribute('aria-selected', 'false');
    await userEvent.click(within(row).getByRole('checkbox'));
    expect(row).toHaveAttribute('aria-selected', 'true');
  });
});

describe('AllocationBoard accessibility', () => {
  it('#823 TC7 the demand card with its legend, chips and ticked row has no axe violations', async () => {
    const { container } = renderBoard(new MemoryMaterialRequestApi(), true);
    const row = await boardRow('ITEM-A Item A30 m');
    await userEvent.click(within(row).getByRole('checkbox'));

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});

describe('AllocationBoard', () => {
  it('MRI-T15 TC1 shows each open line with its exact need and the four counts', async () => {
    renderBoard(new MemoryMaterialRequestApi());

    const row = await boardRow('MR-1 · ORD-1');
    expect(within(row).getByText('ITEM-A Item A')).toBeInTheDocument();
    expect(within(row).getByText('10 m')).toBeInTheDocument();
    expect(within(row).getByText('14 Dec 2026')).toBeInTheDocument();
    expect(await screen.findByText('Lines needed, next 7 days')).toBeInTheDocument();
    expect(screen.getByText('Fully covered')).toBeInTheDocument();
    expect(screen.getByText('Covered after inspection')).toBeInTheDocument();
    expect(screen.getByText('Short')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('MRI-T15 TC2 says each coverage kind in words and in the meter name', async () => {
    const api = new MemoryMaterialRequestApi();
    await api.allocate({
      commandId,
      businessDate: '2026-12-11',
      requestLineIds: [firstRequest.lines[0].lineId],
    });
    renderBoard(api);

    const allocated = await boardRow('MR-1 · ORD-1');
    expect(within(allocated).getByText(/Allocated/)).toBeInTheDocument();
    expect(within(allocated).getByRole('link', { name: 'Issue' })).toHaveAttribute(
      'href',
      `/issue/${firstRequest.materialRequestId}`,
    );
    expect(within(allocated).getByRole('img')).toHaveAttribute('aria-label', 'Allocated 10 m');

    const canAllocate = await boardRow('ITEM-B Item B2 PCE');
    expect(within(canAllocate).getByText('Can allocate 2 PCE')).toBeInTheDocument();
    expect(within(canAllocate).getByRole('img')).toHaveAttribute(
      'aria-label',
      'Available to allocate 2 PCE',
    );

    const waiting = await boardRow('ITEM-B Item B5 PCE');
    expect(within(waiting).getByText('Waiting on inspection or put-away')).toBeInTheDocument();
    expect(within(waiting).getByRole('img')).toHaveAttribute(
      'aria-label',
      'Available to allocate 2 PCE, Waiting on inspection or put-away 3 PCE',
    );

    const short = await boardRow('ITEM-A Item A30 m');
    expect(within(short).getByText('Short 24 m')).toBeInTheDocument();
    expect(within(short).getByRole('img')).toHaveAttribute(
      'aria-label',
      'Available to allocate 6 m, Gap 24 m',
    );
    expect(within(short).queryByRole('link', { name: 'Issue' })).toBeNull();
  });

  it('MRI-T15 TC3 reads the board again with the window the user chose', async () => {
    const api = new MemoryMaterialRequestApi();
    const board = vi.spyOn(api, 'board');
    const boardSummary = vi.spyOn(api, 'boardSummary');
    renderBoard(api);
    await boardRow('MR-1 · ORD-1');
    expect(board).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'next_7_days' }));
    expect(boardSummary).toHaveBeenLastCalledWith('next_7_days');

    await userEvent.click(screen.getByRole('combobox', { name: 'Needed by' }));
    await userEvent.click(await screen.findByTitle('Next 14 days'));

    await boardRow('MR-1 · ORD-1');
    expect(board).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'next_14_days' }));
    await waitFor(() => {
      expect(boardSummary).toHaveBeenLastCalledWith('next_14_days');
    });
  });

  it('MRI-T15 TC4 shows the empty state with no lines and the error state with a failed read', async () => {
    const empty = new MemoryMaterialRequestApi({ ...materialRequestSample, requests: [] });
    const view = renderBoard(empty);
    expect(await screen.findByText('No open request lines in this window.')).toBeInTheDocument();
    view.unmount();

    const failing = new MemoryMaterialRequestApi();
    vi.spyOn(failing, 'board').mockRejectedValue(new Error('offline'));
    renderBoard(failing);
    expect(
      await screen.findByText('The allocation board could not be loaded.'),
    ).toBeInTheDocument();
  });
});

async function openDialogForShortRow() {
  const row = await boardRow('ITEM-A Item A30 m');
  await userEvent.click(within(row).getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Auto-allocate selected' }));
  return screen.findByRole('dialog');
}

function refusal(code: string) {
  return new InventoryCommandFailure({ code, message: 'Server words.' });
}

describe('Allocate from the board', () => {
  it('MRI-T16 TC1 lists each place and quantity to hold and what is short', async () => {
    renderBoard(new MemoryMaterialRequestApi(), true);

    const dialog = await openDialogForShortRow();

    expect(await within(dialog).findByText('Hold 12 m at BIN-1')).toBeInTheDocument();
    expect(within(dialog).getByText('Hold 4 m at BIN-2')).toBeInTheDocument();
    expect(within(dialog).getByText('Short by 14 m')).toBeInTheDocument();
  });

  it('#1562 TC3 names only the free stock passed over because it expires before the day of need', async () => {
    const api = new MemoryMaterialRequestApi();
    const readProposal = api.proposal.bind(api);
    vi.spyOn(api, 'proposal').mockImplementation(async (query) => {
      const { lines } = await readProposal(query);
      return {
        lines: lines.map((line) => {
          const [bin1, bin2] = line.taken;
          const none = { ...bin1.quantity, value: '0' };
          return {
            ...line,
            skipped: [
              { ...bin1, reason: 'expired' as const },
              { ...bin2, reason: 'need_met' as const },
              {
                ...bin2,
                stockKeyId: crypto.randomUUID(),
                quantity: none,
                reason: 'expired' as const,
              },
            ],
          };
        }),
      };
    });
    renderBoard(api, true);

    const dialog = await openDialogForShortRow();

    await within(dialog).findByText('Hold 12 m at BIN-1');
    expect(
      within(dialog)
        .getAllByText(/^Not held/)
        .map((entry) => entry.textContent),
    ).toEqual(['Not held, expired by the day it is needed: 12 m at BIN-1']);
  });

  it('MRI-T16 TC2 sends one command with one id, reuses it on retry and reloads the board', async () => {
    const api = new MemoryMaterialRequestApi();
    const allocate = vi.spyOn(api, 'allocate');
    allocate.mockRejectedValueOnce(new Error('offline'));
    const board = vi.spyOn(api, 'board');
    renderBoard(api, true);

    const row = await boardRow('MR-1 · ORD-1');
    await userEvent.click(within(row).getByRole('button', { name: 'Allocate 10 m' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Hold 10 m at BIN-1');
    const readsBefore = board.mock.calls.length;

    await userEvent.click(within(dialog).getByRole('button', { name: 'Allocate' }));
    expect(
      await within(dialog).findByText(
        'The result is not known. Press again: sending it again is safe.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Allocate/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(allocate).toHaveBeenCalledTimes(2);
    expect(allocate.mock.calls[0][0].commandId).toBe(allocate.mock.calls[1][0].commandId);
    expect(allocate.mock.calls[1][0].requestLineIds).toHaveLength(1);
    expect(board.mock.calls.length).toBeGreaterThan(readsBefore);
    expect(
      within(await boardRow('MR-1 · ORD-1')).getByRole('link', { name: 'Issue' }),
    ).toBeVisible();
  });

  it('MRI-T16 TC3 says insufficient stock in plain words and reads the proposal again', async () => {
    const api = new MemoryMaterialRequestApi();
    vi.spyOn(api, 'allocate').mockRejectedValue(refusal('insufficient_stock'));
    const proposal = vi.spyOn(api, 'proposal');
    renderBoard(api, true);

    const dialog = await openDialogForShortRow();
    await within(dialog).findByText('Hold 12 m at BIN-1');
    expect(proposal).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allocate' }));

    expect(
      await within(dialog).findByText(
        'The stock changed and no longer covers this. The new proposal is shown.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(proposal).toHaveBeenCalledTimes(2);
    });
  });

  it('MRI-T16 TC3 says no allocation policy in plain words without reading the proposal again', async () => {
    const api = new MemoryMaterialRequestApi();
    vi.spyOn(api, 'allocate').mockRejectedValue(refusal('no_allocation_policy'));
    const proposal = vi.spyOn(api, 'proposal');
    renderBoard(api, true);

    const dialog = await openDialogForShortRow();
    await within(dialog).findByText('Hold 12 m at BIN-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allocate' }));

    expect(
      await within(dialog).findByText('No allocation rule applies to this request.'),
    ).toBeInTheDocument();
    expect(proposal).toHaveBeenCalledTimes(1);
  });

  it('MRI-T16 TC4 shows no allocate button and no selection without the permission', async () => {
    renderBoard(new MemoryMaterialRequestApi());

    const row = await boardRow('MR-1 · ORD-1');
    expect(within(row).getByText('Can allocate 10 m')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /llocate/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Pick' })).toBeNull();
  });
});
