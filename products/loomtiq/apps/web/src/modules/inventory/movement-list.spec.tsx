import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type { MovementPage } from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  MovementList,
  movementSampleIds,
  type InventoryReadApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const firstPageRows = 50;
const manyMovementsCount = 120;
const sampleRowCount = 3;
const headerRowCount = 1;

function movementHref(movementId: string) {
  return `/inventory/movement/${movementId}`;
}

function renderList(api: InventoryReadApi) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <MovementList api={api} movementHref={movementHref} />
    </UiKitProvider>,
  );
}

async function listTable() {
  return screen.findByRole('table', { name: 'Stock movements' });
}

function bodyRows(table: HTMLElement) {
  return within(table).getAllByRole('row').slice(headerRowCount);
}

/** The sample api, with `movements` answered by `answer` instead. */
class AnsweringApi extends MemoryInventoryReadApi {
  constructor(private readonly answer: () => Promise<MovementPage>) {
    super();
  }

  override movements(): Promise<MovementPage> {
    return this.answer();
  }
}

function manyMovementsApi() {
  const template = inventorySample.movements.find(
    (movement) => movement.movementId === movementSampleIds.receipt,
  );
  if (template === undefined) {
    throw new Error('The sample has no receipt movement.');
  }
  const movements = Array.from({ length: manyMovementsCount }, (_, index) => ({
    ...template,
    movementId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  }));
  return new MemoryInventoryReadApi({ ...inventorySample, movements });
}

describe('movement list', () => {
  it('INV-MV06 TC1 movements are listed with a link to each', async () => {
    renderList(new MemoryInventoryReadApi());
    const table = await listTable();
    const rows = bodyRows(table);

    expect(rows).toHaveLength(sampleRowCount);
    const receiptRow = rows.find((row) => within(row).queryByText('RN-901') !== null);
    if (receiptRow === undefined) {
      throw new Error('The receipt row is missing.');
    }
    const link = within(receiptRow).getByRole('link');
    expect(link).toHaveAttribute('href', movementHref(movementSampleIds.receipt));
    expect(link).toHaveTextContent(/1 Nov 2026.*13:30/);
    expect(within(receiptRow).getByText('Received')).toBeInTheDocument();
    expect(within(receiptRow).getByText('3')).toBeInTheDocument();
    expect(within(receiptRow).getByText('Store keeper')).toBeInTheDocument();
    const reversalRow = rows.find((row) => within(row).queryByText('Reversal') !== null);
    expect(reversalRow).toBeDefined();
    expect(within(rows[0] ?? receiptRow).getByText('—')).toBeInTheDocument();
    expect(within(table).getAllByRole('link')).toHaveLength(sampleRowCount);
  });

  it('INV-MV06 TC2 Load more adds the next page', async () => {
    renderList(manyMovementsApi());
    const table = await listTable();
    expect(bodyRows(table)).toHaveLength(firstPageRows);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(bodyRows(table)).toHaveLength(firstPageRows * 2);
    });
  });

  it('INV-MV06 TC3 no movements shows the empty state', async () => {
    renderList(new AnsweringApi(() => Promise.resolve({ rows: [], nextPageToken: null })));

    expect(await screen.findByText('No movements yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('INV-MV06 TC4 a failed read shows the failed state and Try again loads it again', async () => {
    const sample = new MemoryInventoryReadApi();
    let attempts = 0;
    const api = new AnsweringApi(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('The read failed.'))
        : sample.movements({ pageSize: firstPageRows });
    });
    renderList(api);

    expect(await screen.findByText('The movements could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(bodyRows(await listTable())).toHaveLength(sampleRowCount);
    expect(attempts).toBe(2);
  });

  it('INV-MV06 TC5 the list has no accessibility violations', async () => {
    const { container } = renderList(new MemoryInventoryReadApi());
    await listTable();

    const { violations } = await axe.run(container);
    expect(violations).toEqual([]);
  });

  it('#1830 TC5 draws the tabs, with only Done chosen and the open lists turned off', async () => {
    renderList(new MemoryInventoryReadApi());
    await listTable();

    expect(screen.getByRole('tab', { name: 'Done' })).toHaveAttribute('aria-selected', 'true');
    const allOpen = screen.getByRole('tab', { name: 'All open' });
    expect(allOpen).toHaveAttribute('aria-disabled', 'true');
    expect(allOpen).toHaveAccessibleDescription('Open movements are not built yet');
    const needsApproval = screen.getByRole('tab', { name: 'Needs my approval' });
    expect(needsApproval).toHaveAttribute('aria-disabled', 'true');
    expect(needsApproval).toHaveAccessibleDescription('Approvals are not built yet');
  });

  it('#1830 TC6 choosing a row opens its panel beside the list', async () => {
    renderList(new MemoryInventoryReadApi());
    const table = await listTable();
    expect(screen.getByText('Choose a movement to see it here.')).toBeInTheDocument();

    fireEvent.click(within(table).getByRole('button', { name: /^Received/ }));

    const panel = await screen.findByRole('region', { name: 'Received' });
    expect(within(panel).getByText('Done')).toBeInTheDocument();
    expect(within(panel).getByText('Store keeper')).toBeInTheDocument();
    expect(within(panel).getByText('RN-901')).toBeInTheDocument();
    const lines = within(panel).getByRole('table', { name: 'Movement lines' });
    expect(bodyRows(lines)).toHaveLength(3);
    expect(within(table).getAllByRole('row', { selected: true })).toHaveLength(1);
  });

  it('#1830 TC7 the panel turns off what the server does not give', async () => {
    const { container } = renderList(new MemoryInventoryReadApi());
    const table = await listTable();
    fireEvent.click(within(table).getByRole('button', { name: /^Received/ }));
    const panel = await screen.findByRole('region', { name: 'Received' });

    expect(within(panel).getByText('Movement value is not built yet')).toBeInTheDocument();
    expect(within(panel).getByText('Approval path')).toBeInTheDocument();
    for (const name of ['Approve', 'Reject']) {
      expect(within(panel).getByRole('button', { name })).toBeDisabled();
    }
    const { violations } = await axe.run(container);
    expect(violations).toEqual([]);
  });
});
