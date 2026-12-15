import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stockCountErrors, stockCountLimits } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  MemoryStockCountApi,
  StockCountList,
  stockCountSampleId,
  type StockCountApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const placeA1 = stockCountSampleId('place', 1);
const placeA3 = stockCountSampleId('place', 3);
const placeB1 = stockCountSampleId('place', 4);

async function loadPlaces() {
  return [
    { value: placeA1, label: 'STO-A1' },
    { value: placeB1, label: 'STO-B1' },
  ];
}

async function loadPlacesForOpen() {
  return [
    { value: placeB1, label: 'STO-B1' },
    { value: placeA3, label: 'STO-A3' },
  ];
}

function renderList(
  api: StockCountApi,
  canOpen = true,
  placesLoader: () => ReturnType<typeof loadPlaces> = loadPlaces,
) {
  const onOpenCount = vi.fn();
  const view = render(
    <UiKitProvider>
      <StockCountList
        api={api}
        canOpen={canOpen}
        onOpenCount={onOpenCount}
        loadPlaces={placesLoader}
      />
    </UiKitProvider>,
  );
  return { onOpenCount, ...view };
}

async function listTable() {
  return screen.findByRole('table', { name: 'Stock counts' });
}

async function listRow(text: string) {
  const table = await listTable();
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes(text));
  if (!row) {
    throw new Error(`No list row holds ${text}.`);
  }
  return row;
}

async function openDialog() {
  await userEvent.click(screen.getByRole('button', { name: 'Open count' }));
  return screen.findByRole('dialog');
}

describe('Stock counts list', () => {
  it('CNT-T09 TC1 lists every sample count and filters by review state', async () => {
    renderList(new MemoryStockCountApi());

    expect(await listRow('CNT-00001')).toBeInTheDocument();
    expect(await listRow('CNT-00002')).toBeInTheDocument();
    expect(await listRow('CNT-00003')).toBeInTheDocument();

    const counting = await listRow('CNT-00001');
    expect(within(counting).getByText('STO-A1')).toBeInTheDocument();
    expect(within(counting).getByText('Counting')).toBeInTheDocument();
    expect(within(counting).getByText('1 of 2 counted')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    await userEvent.click(await screen.findByTitle('Review'));

    expect(await listRow('CNT-00002')).toBeInTheDocument();
    expect(screen.queryByText('CNT-00001')).toBeNull();
    expect(screen.queryByText('CNT-00003')).toBeNull();

    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    await userEvent.click(await screen.findByTitle('Cancelled'));

    expect(await screen.findByText('No stock counts match this state.')).toBeInTheDocument();
    expect(screen.queryByText('No stock counts yet.')).toBeNull();
  });

  it('CNT-T09 TC2 shows no open button without permission to open a count', async () => {
    renderList(new MemoryStockCountApi(), false);
    await listRow('CNT-00001');
    expect(screen.queryByRole('button', { name: 'Open count' })).toBeNull();
  });

  it('CNT-T09 TC3 reuses one command id when a blind open is retried after a failure', async () => {
    const api = new MemoryStockCountApi();
    const open = vi.spyOn(api, 'open');
    open.mockRejectedValueOnce(new Error('offline'));
    renderList(api, true, loadPlacesForOpen);

    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-B1' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-A3' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Blind count' }));

    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));
    expect(
      await within(dialog).findByText('The count could not be opened. Try again.'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Open count/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(open).toHaveBeenCalledTimes(2);
    const first = open.mock.calls[0]?.[0];
    const second = open.mock.calls[1]?.[0];
    expect(first?.commandId).toBe(second?.commandId);
    expect(first?.blind).toBe(true);
    const sortedPlaces = [placeA3, placeB1];
    expect(first?.locationIds).toEqual(sortedPlaces);
    expect(second?.locationIds).toEqual(sortedPlaces);
  });

  it('CNT-T09 TC3 sends place ids in sorted order when places were picked out of order', async () => {
    const api = new MemoryStockCountApi();
    const open = vi.spyOn(api, 'open').mockResolvedValue({
      commandId: '0199b2a0-7c31-7abc-8def-010000000099',
      stockCountId: stockCountSampleId('count', 99),
      number: 'CNT-00099',
      lineCount: 0,
    });
    renderList(api, true, loadPlacesForOpen);

    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-B1' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-A3' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(open.mock.calls[0]?.[0].locationIds).toEqual([placeA3, placeB1]);
  });

  it('CNT-T09 TC4 shows an overlap refusal with the other count number and keeps the dialog open', async () => {
    const api = new MemoryStockCountApi();
    renderList(api);

    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-A1' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(stockCountErrors.scopeOverlap.message);
    expect(alert).toHaveTextContent('CNT-00001');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('CNT-T09 open dialog refuses more than the place limit before send', async () => {
    const overLimit = stockCountLimits.placesMax + 1;
    async function loadManyPlaces() {
      return Array.from({ length: overLimit }, (_, index) => ({
        value: `0199b2a0-7c31-7abc-8def-04000000${String(index).padStart(4, '0')}`,
        label: `STO-${index}`,
      }));
    }
    const api = new MemoryStockCountApi();
    const open = vi.spyOn(api, 'open');
    renderList(api, true, loadManyPlaces);

    const dialog = await openDialog();
    // By label and fireEvent: 51 role queries and pointer sequences take tens of seconds in jsdom.
    for (let index = 0; index < overLimit; index += 1) {
      fireEvent.click(within(dialog).getByLabelText(`Place STO-${index}`));
    }
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    expect(
      await within(dialog).findByText(`A count has at most ${stockCountLimits.placesMax} places.`),
    ).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  });

  it('CNT-T09 list number button opens the count', async () => {
    const countOneId = stockCountSampleId('count', 1);
    const { onOpenCount } = renderList(new MemoryStockCountApi());
    await listRow('CNT-00001');
    await userEvent.click(screen.getByRole('button', { name: 'CNT-00001' }));
    expect(onOpenCount).toHaveBeenCalledOnce();
    expect(onOpenCount).toHaveBeenCalledWith(countOneId);
  });

  it('CNT-T09 TC5 shows a scope-too-large refusal with both numbers and the quiet-time hint before submit', async () => {
    const api = new MemoryStockCountApi();
    vi.spyOn(api, 'open').mockRejectedValue(
      new InventoryCommandFailure({
        code: stockCountErrors.scopeTooLarge.code,
        message: stockCountErrors.scopeTooLarge.message,
        fieldMessage: '6,200 lines, limit 5,000',
      }),
    );
    renderList(api);

    const dialog = await openDialog();
    expect(
      within(dialog).getByText(
        'Opening a large count briefly holds its stock. Open it at a quiet time.',
      ),
    ).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-B1' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(stockCountErrors.scopeTooLarge.message);
    expect(alert).toHaveTextContent('6,200 lines, limit 5,000');
    expect(alert).toHaveTextContent('Count one zone at a time');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
