import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type { MovementQuery, MovementView } from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  MovementScreen,
  movementSampleIds,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const listHref = '/inventory/movements';
const firstPageLines = 50;
const secondPageLines = 50;
const lastPageLines = 20;
const receiptLines = 3;
const headerRowCount = 1;
const unknownMovementId = '00000000-0000-4000-8000-000000000000';

function renderScreen(api: InventoryReadApi, movementId: string) {
  return render(
    <UiKitProvider timeZone="UTC">
      <MovementScreen api={api} movementId={movementId} listHref={listHref} />
    </UiKitProvider>,
  );
}

async function linesTable() {
  return screen.findByRole('table', { name: 'Movement lines' });
}

function bodyRows(table: HTMLElement) {
  return within(table).getAllByRole('row').slice(headerRowCount);
}

/** The sample api, with `movement` answered by `answer` instead. */
class AnsweringApi extends MemoryInventoryReadApi {
  constructor(private readonly answer: () => Promise<MovementView | null>) {
    super();
  }

  override movement(): Promise<MovementView | null> {
    return this.answer();
  }
}

/** The sample api, whose first request for a further page of lines is refused. */
class NextPageDownOnceApi extends MemoryInventoryReadApi {
  private isNextPageDown = true;

  override movement(movementId: string, query: MovementQuery): Promise<MovementView | null> {
    if (query.pageToken !== undefined && this.isNextPageDown) {
      this.isNextPageDown = false;
      return Promise.reject(new Error('The next page is down.'));
    }
    return super.movement(movementId, query);
  }
}

describe('movement screen', () => {
  it('INV-MV05 TC1 a movement shows its facts and lines', async () => {
    renderScreen(new MemoryInventoryReadApi(), movementSampleIds.receipt);
    const table = await linesTable();

    expect(screen.getByRole('heading', { name: 'Stock movement' })).toBeInTheDocument();
    expect(screen.getByText('Received')).toBeInTheDocument();
    expect(screen.getByText('2026-11-01')).toBeInTheDocument();
    expect(screen.getByText('Store keeper')).toBeInTheDocument();
    expect(screen.getByText('RN-901')).toBeInTheDocument();
    expect(bodyRows(table)).toHaveLength(receiptLines);
    expect(within(table).getAllByText('1 m').length).toBeGreaterThan(0);
    expect(screen.queryByText('Reversal')).not.toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(within(crumbs).getByText('Stock movements')).toBeInTheDocument();
  });

  it('INV-MV05 TC2 a movement of 120 lines loads 50, then 50, then 20, then Load more is gone', async () => {
    renderScreen(new MemoryInventoryReadApi(), movementSampleIds.large);
    const table = await linesTable();
    expect(bodyRows(table)).toHaveLength(firstPageLines);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(firstPageLines + secondPageLines);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(firstPageLines + secondPageLines + lastPageLines);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('INV-MV05 TC3 a reversal shows the Reversal chip', async () => {
    renderScreen(new MemoryInventoryReadApi(), movementSampleIds.reversal);
    await linesTable();

    expect(screen.getByText('Reversal')).toBeInTheDocument();
  });

  it('INV-MV05 TC4 an unknown movement shows the not-found state', async () => {
    renderScreen(new MemoryInventoryReadApi(), unknownMovementId);

    expect(await screen.findByText('That movement was not found.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('INV-MV05 TC5 a failed read shows the failed state and Try again loads it again', async () => {
    const sample = new MemoryInventoryReadApi();
    let attempts = 0;
    const api = new AnsweringApi(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('The read failed.'))
        : sample.movement(movementSampleIds.receipt, { pageSize: firstPageLines });
    });
    renderScreen(api, movementSampleIds.receipt);

    expect(await screen.findByText('The movement could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    const table = await linesTable();
    expect(bodyRows(table)).toHaveLength(receiptLines);
    expect(attempts).toBe(2);
  });

  it('#705 TC4 a failed Load more keeps the lines, and Try again loads the next page', async () => {
    renderScreen(new NextPageDownOnceApi(), movementSampleIds.large);
    const table = await linesTable();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(bodyRows(table)).toHaveLength(firstPageLines);

    fireEvent.click(tryAgain);
    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(firstPageLines + secondPageLines);
    });
  });

  it('INV-MV05 TC6 the lines table has a name, Load more is a button, and the page has no accessibility violations', async () => {
    const { container } = renderScreen(new MemoryInventoryReadApi(), movementSampleIds.large);
    await linesTable();

    const loadMore = screen.getByRole('button', { name: 'Load more' });
    expect(loadMore).toBeEnabled();
    expect(loadMore.tabIndex).toBeGreaterThanOrEqual(0);
    const { violations } = await axe.run(container);
    expect(violations).toEqual([]);
  });
});
