import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AllocationBoardPage, AllocationBoardSummary } from '@loomtiq/contracts';
import { AllocationBoard, MemoryMaterialRequestApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

/** Answers the tiles with four different counts, so each tile can be told apart. */
class DistinctCountsApi extends MemoryMaterialRequestApi {
  override boardSummary(): Promise<AllocationBoardSummary> {
    return Promise.resolve({
      businessDate: '2026-12-11',
      linesInWindow: 11,
      fullyCovered: 22,
      coveredAfterInspection: 33,
      short: 44,
    });
  }
}

/** Says another page follows the rows it returns. */
class NextPageApi extends MemoryMaterialRequestApi {
  override async board(...args: Parameters<MemoryMaterialRequestApi['board']>) {
    const page: AllocationBoardPage = await super.board(...args);
    return { ...page, nextPageToken: 'page-2' };
  }
}

async function renderedBoard(
  api: MemoryMaterialRequestApi = new MemoryMaterialRequestApi(),
  canAllocate = true,
) {
  const view = render(
    <UiKitProvider>
      <AllocationBoard
        api={api}
        issueHref={(id) => `/issue/${id}`}
        canAllocate={canAllocate}
        canRelease={canAllocate}
      />
    </UiKitProvider>,
  );
  await screen.findByRole('table', { name: 'Allocation board' });
  return view;
}

function colourOf(element: HTMLElement): string {
  return element.style.color;
}

/** The figure's colour sits on the span around the number. */
function figureColourOf(value: HTMLElement): string {
  return value.parentElement === null ? '' : colourOf(value.parentElement);
}

describe('allocation board frame', () => {
  it('#821 TC1 the header has one title, the subtitle, the crumbs, the window and Auto-allocate', async () => {
    await renderedBoard();

    expect(screen.getAllByRole('heading', { name: 'Allocation board' })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Allocation board');
    expect(
      screen.getByText('Open request lines against the stock that can cover them.'),
    ).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('Inventory')).toBeInTheDocument();
    expect(within(crumbs).getByText('Allocation board')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Needed by' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Auto-allocate selected' })).toBeInTheDocument();
  });

  it('#821 TC2 without the permission the window select shows and Auto-allocate does not', async () => {
    await renderedBoard(new MemoryMaterialRequestApi(), false);

    expect(screen.getByRole('combobox', { name: 'Needed by' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Auto-allocate selected' })).toBeNull();
  });

  it('#821 TC3 the first tile names the window the board is read for', async () => {
    await renderedBoard();
    expect(await screen.findByText('Lines needed, next 7 days')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('combobox', { name: 'Needed by' }));
    await userEvent.click(await screen.findByTitle('Next 14 days'));
    expect(await screen.findByText('Lines needed, next 14 days')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('combobox', { name: 'Needed by' }));
    await userEvent.click(await screen.findByTitle('All'));
    expect(await screen.findByText('Lines needed, all dates')).toBeInTheDocument();
  });

  it('#821 TC4 tiles two to four carry their details and tones, and Short shows its value in the error colour', async () => {
    await renderedBoard(new DistinctCountsApi());

    const covered = await screen.findByText('by released stock');
    const afterInspection = screen.getByText('depends on inspection');
    const shortDetail = screen.getByText('Buy or use a substitute');
    const shortValue = screen.getByText('44');
    expect(colourOf(covered)).not.toBe('');
    expect(colourOf(covered)).not.toBe(colourOf(afterInspection));
    expect(figureColourOf(shortValue)).toBe(colourOf(afterInspection));
    expect(figureColourOf(shortValue)).not.toBe(figureColourOf(screen.getByText('11')));
    expect(colourOf(shortDetail)).toBe(colourOf(afterInspection));
  });

  it('#821 TC5 no footer strip shows without a next page, and Load more shows with one', async () => {
    const view = await renderedBoard();
    expect(view.container.querySelector('.lq-card-footer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    view.unmount();

    const nextPage = new NextPageApi();
    const board = vi.spyOn(nextPage, 'board');
    await renderedBoard(nextPage);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(board).toHaveBeenLastCalledWith(expect.objectContaining({ pageToken: 'page-2' }));
  });

  it('#821 TC7 the frame has no axe violations', async () => {
    const { container } = await renderedBoard();
    await screen.findByText('by released stock');

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
