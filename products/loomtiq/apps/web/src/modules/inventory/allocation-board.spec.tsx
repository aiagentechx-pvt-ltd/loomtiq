import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AllocationBoard,
  MemoryMaterialRequestApi,
  materialRequestSample,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const firstRequest = materialRequestSample.requests[0];
const commandId = '0199b2a0-7c31-7abc-8def-990000000001';

function renderBoard(api: MaterialRequestApi) {
  return render(
    <UiKitProvider>
      <AllocationBoard api={api} issueHref={(id) => `/issue/${id}`} />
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
    renderBoard(api);
    await boardRow('MR-1 · ORD-1');
    expect(board).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'next_7_days' }));

    await userEvent.click(screen.getByRole('combobox', { name: 'Needed by' }));
    await userEvent.click(await screen.findByTitle('Next 14 days'));

    await boardRow('MR-1 · ORD-1');
    expect(board).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'next_14_days' }));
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
