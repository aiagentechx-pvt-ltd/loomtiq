import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stockCountErrors, stockCountLimits } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  MemoryStockCountApi,
  StockCountList,
  stockCountSampleId,
  type PlaceFinder,
  type StockCountApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const placeA1 = stockCountSampleId('place', 1);
const placeA3 = stockCountSampleId('place', 3);
const placeB1 = stockCountSampleId('place', 4);

type Place = { value: string; label: string };

const placesA: Place[] = [
  { value: placeA1, label: 'STO-A1' },
  { value: placeB1, label: 'STO-B1' },
];
const placesForOpen: Place[] = [
  { value: placeB1, label: 'STO-B1' },
  { value: placeA3, label: 'STO-A3' },
];

/** A finder over fixed places that keeps those whose code holds the search. */
function finderOf(places: Place[]): PlaceFinder {
  return (search) =>
    Promise.resolve({
      rows: places.filter((place) => place.label.includes(search ?? '')),
      nextPageToken: null,
    });
}

function renderList(
  api: StockCountApi,
  canOpen = true,
  findPlaces: PlaceFinder = finderOf(placesA),
) {
  const onOpenCount = vi.fn();
  const view = render(
    <UiKitProvider>
      <StockCountList
        api={api}
        canOpen={canOpen}
        onOpenCount={onOpenCount}
        findPlaces={findPlaces}
      />
    </UiKitProvider>,
  );
  return { onOpenCount, ...view };
}

/** Opens the picker and chooses the place with this code. */
async function addPlace(dialog: HTMLElement, code: string) {
  fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Add a place' }));
  fireEvent.click(await screen.findByTitle(code));
}

/** An in-memory api whose open command is spied on and answers with a new count. */
function apiThatOpensCount99() {
  const api = new MemoryStockCountApi();
  const open = vi.spyOn(api, 'open').mockResolvedValue({
    commandId: '0199b2a0-7c31-7abc-8def-010000000099',
    stockCountId: stockCountSampleId('count', 99),
    number: 'CNT-00099',
    lineCount: 0,
  });
  return { api, open };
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
    renderList(api, true, finderOf(placesForOpen));

    const dialog = await openDialog();
    await addPlace(dialog, 'STO-B1');
    await addPlace(dialog, 'STO-A3');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Blind count' }));

    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));
    expect(
      await within(dialog).findByText(
        'The result is not known. Press again: sending it again is safe.',
      ),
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
    const { api, open } = apiThatOpensCount99();
    renderList(api, true, finderOf(placesForOpen));

    const dialog = await openDialog();
    await addPlace(dialog, 'STO-B1');
    await addPlace(dialog, 'STO-A3');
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
    await addPlace(dialog, 'STO-A1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(stockCountErrors.scopeOverlap.message);
    expect(alert).toHaveTextContent('CNT-00001');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('CNT-T09 open dialog refuses more than the place limit before send', async () => {
    const overLimit = stockCountLimits.placesMax + 1;
    const manyPlaces = Array.from({ length: overLimit }, (_, index) => ({
      value: `0199b2a0-7c31-7abc-8def-04000000${String(index).padStart(4, '0')}`,
      label: `STO-${index}`,
    }));
    const api = new MemoryStockCountApi();
    const open = vi.spyOn(api, 'open');
    const findExact: PlaceFinder = (search) =>
      Promise.resolve({
        rows: manyPlaces.filter((place) => search === undefined || place.label === search),
        nextPageToken: null,
      });
    renderList(api, true, findExact);

    const dialog = await openDialog();
    // The list shows only a window of rows, so each place is found by typing its whole code.
    for (let index = 0; index < overLimit; index += 1) {
      const box = within(dialog).getByRole('combobox', { name: 'Add a place' });
      fireEvent.mouseDown(box);
      fireEvent.change(box, { target: { value: `STO-${index}` } });
      fireEvent.click(await screen.findByTitle(`STO-${index}`));
    }
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    expect(
      await within(dialog).findByText(`A count has at most ${stockCountLimits.placesMax} places.`),
    ).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  }, 120_000);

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

    await addPlace(dialog, 'STO-B1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(stockCountErrors.scopeTooLarge.message);
    expect(alert).toHaveTextContent('6,200 lines, limit 5,000');
    expect(alert).toHaveTextContent('Count one zone at a time');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('PICK-05 TC1 a place is added by search and listed as chosen', async () => {
    renderList(new MemoryStockCountApi());
    const dialog = await openDialog();
    const confirm = within(dialog).getByRole('button', { name: 'Open count' });
    expect(confirm).toBeDisabled();

    const box = within(dialog).getByRole('combobox', { name: 'Add a place' });
    fireEvent.mouseDown(box);
    fireEvent.change(box, { target: { value: 'B1' } });
    await waitFor(() => {
      expect(screen.queryByTitle('STO-A1')).toBeNull();
    });
    fireEvent.click(await screen.findByTitle('STO-B1'));

    expect(within(dialog).getByRole('checkbox', { name: 'Place STO-B1' })).toBeChecked();
    expect(confirm).toBeEnabled();
  });

  it('PICK-05 TC2 the finder is asked for the first page, a search and the next page of that search', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [], nextPageToken: null })
      .mockResolvedValueOnce({
        rows: [{ value: placeA1, label: 'STO-A1' }],
        nextPageToken: 'next-1',
      })
      .mockResolvedValueOnce({ rows: [{ value: placeB1, label: 'STO-B1' }], nextPageToken: null });
    renderList(new MemoryStockCountApi(), true, find);
    const dialog = await openDialog();
    expect(find).toHaveBeenCalledWith(undefined, undefined);

    const box = within(dialog).getByRole('combobox', { name: 'Add a place' });
    fireEvent.mouseDown(box);
    fireEvent.change(box, { target: { value: 'STO' } });
    fireEvent.click(await screen.findByTitle('Load more'));

    expect(await screen.findByTitle('STO-B1')).toBeInTheDocument();
    expect(screen.getByTitle('STO-A1')).toBeInTheDocument();
    expect(find).toHaveBeenNthCalledWith(2, 'STO', undefined);
    expect(find).toHaveBeenLastCalledWith('STO', 'next-1');
  });

  it('PICK-05 TC3 an unchecked place is left out of the open command', async () => {
    const { api, open } = apiThatOpensCount99();
    renderList(api, true, finderOf(placesForOpen));
    const dialog = await openDialog();
    await addPlace(dialog, 'STO-B1');
    await addPlace(dialog, 'STO-A3');

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Place STO-B1' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open count' }));

    await waitFor(() => {
      expect(open).toHaveBeenCalledOnce();
    });
    expect(open.mock.calls[0]?.[0].locationIds).toEqual([placeA3]);
    expect(open.mock.calls[0]?.[0].itemIds).toEqual([]);
    expect(open.mock.calls[0]?.[0].blind).toBe(false);
  });

  it('PICK-05 TC5 a first page that fails shows the error with a retry that loads the places', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ rows: placesA, nextPageToken: null });
    renderList(new MemoryStockCountApi(), true, find);
    const dialog = await openDialog();

    expect(await within(dialog).findByText('The places could not be loaded.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(within(dialog).queryByText('The places could not be loaded.')).toBeNull();
    });
    await addPlace(dialog, 'STO-A1');
    expect(within(dialog).getByRole('checkbox', { name: 'Place STO-A1' })).toBeChecked();
  });
});
