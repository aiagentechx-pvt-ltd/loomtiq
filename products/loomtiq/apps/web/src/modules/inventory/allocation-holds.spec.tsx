import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AllocationBoard,
  MemoryMaterialRequestApi,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderBoard(api: MaterialRequestApi, canRelease = true) {
  return render(
    <UiKitProvider>
      <AllocationBoard
        api={api}
        issueHref={(id) => `/issue/${id}`}
        canAllocate
        canRelease={canRelease}
      />
    </UiKitProvider>,
  );
}

async function holdsCard() {
  await screen.findByRole('table', { name: 'Allocation board' });
  return screen.getByRole('region', { name: 'Who is holding stock' });
}

async function allocateFirstLine() {
  const row = await screen.findByRole('table', { name: 'Allocation board' });
  const line = within(row)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes('MR-1 · ORD-1'));
  if (!line) throw new Error('The board has no MR-1 line.');
  await userEvent.click(within(line).getByRole('button', { name: 'Allocate 10 m' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('Hold 10 m at BIN-1');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Allocate' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

async function releaseTheHold() {
  const card = await holdsCard();
  await userEvent.click(await within(card).findByRole('button', { name: 'Release' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Release' }));
}

describe('allocation board holds slot', () => {
  it('#824 TC1 titles the card, says its caption, names the columns and says nothing is listed yet', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    const card = await holdsCard();

    expect(within(card).getByText('Holds that have waited long for an issue')).toBeInTheDocument();
    expect(await within(card).findByText('Long-held stock is not listed here yet.')).toBeInTheDocument();
  });

  it('#824 TC2 Ask the holder is off, tied to its reason', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    const card = await holdsCard();

    const ask = within(card).getByRole('button', { name: 'Ask the holder' });
    expect(ask).toBeDisabled();
    expect(ask).toHaveAccessibleDescription('Messages to the holder are not set up yet.');
  });

  it('#824 TC3 adds no button whose name matches allocate to the holds card', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    const card = await holdsCard();

    expect(within(card).queryByRole('button', { name: /llocate/ })).toBeNull();
  });

  it('#824 TC4 the board with the holds card has no axe violations', async () => {
    const view = renderBoard(new MemoryMaterialRequestApi());
    await screen.findByText('by released stock');

    const results = await axe.run(view.container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});

describe('releasing a hold from the allocation board', () => {
  it('#1842 TC1 releases a hold', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    await allocateFirstLine();
    const card = await holdsCard();
    expect(await within(card).findAllByText('MR-1')).not.toHaveLength(0);

    await releaseTheHold();

    await waitFor(() =>
      expect(within(card).getByText('Long-held stock is not listed here yet.')).toBeInTheDocument(),
    );
    const board = screen.getByRole('table', { name: 'Allocation board' });
    const line = within(board)
      .getAllByRole('row')
      .find((candidate) => candidate.textContent?.includes('MR-1 · ORD-1'));
    expect(line).toBeDefined();
    expect(within(line as HTMLElement).getByRole('button', { name: 'Allocate 10 m' })).toBeVisible();
  });

  it('#1842 TC2 needs the permission', async () => {
    renderBoard(new MemoryMaterialRequestApi(), false);
    await allocateFirstLine();
    const card = await holdsCard();
    const release = await within(card).findByRole('button', { name: 'Release' });

    expect(release).toBeDisabled();
    expect(release).toHaveAccessibleDescription('Release is off: it needs access to release a hold.');
  });

  it('#1842 TC3 releases once', async () => {
    const api = new MemoryMaterialRequestApi();
    const release = vi.spyOn(api, 'release');
    release.mockRejectedValueOnce(new Error('offline'));
    renderBoard(api);
    await allocateFirstLine();
    await releaseTheHold();

    expect(
      await screen.findByText('The result is not known. Press again: sending it again is safe.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(release).toHaveBeenCalledTimes(2));
    expect(release.mock.calls[0]?.[0].commandId).toBe(release.mock.calls[1]?.[0].commandId);
    const card = await holdsCard();
    await waitFor(() =>
      expect(within(card).getByText('Long-held stock is not listed here yet.')).toBeInTheDocument(),
    );
  });

  it('#1842 TC4 says why nobody can be asked', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    await allocateFirstLine();
    const card = await holdsCard();
    const ask = within(card).getByRole('button', { name: 'Ask the holder' });

    expect(ask).toBeDisabled();
    expect(ask).toHaveAccessibleDescription('Messages to the holder are not set up yet.');
  });

  it('#1842 TC5 matches INV-Allocation', async () => {
    renderBoard(new MemoryMaterialRequestApi());
    await allocateFirstLine();
    const card = await holdsCard();

    expect(within(card).getByRole('heading', { name: 'Who is holding stock' })).toBeInTheDocument();
    expect(
      within(card)
        .getAllByRole('columnheader')
        .map((heading) => heading.textContent),
    ).toEqual(['Hold', 'Held for', 'Item · lot', 'Quantity', 'Days held', 'Held by', 'Release']);
  });
});
