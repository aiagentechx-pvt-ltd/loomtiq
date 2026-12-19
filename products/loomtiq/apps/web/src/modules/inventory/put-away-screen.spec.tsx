import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceResult, PutAwayCommand, StockLine } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  MemoryInventoryReadApi,
  PutAwayScreen,
  type InventoryCommandApi,
  type PlaceFinder,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const storageLocations = [
  { value: '0199b2a0-7c31-7abc-8def-770000000001', label: 'S-01' },
  { value: '0199b2a0-7c31-7abc-8def-770000000002', label: 'S-02' },
];
const placeResult: PlaceResult = {
  commandId: '0199b2a0-7c31-7abc-8def-880000000001',
  movementId: '0199b2a0-7c31-7abc-8def-880000000002',
  lineIds: [],
  lines: [],
};

async function sampleLines(): Promise<readonly StockLine[]> {
  const { rows } = await new MemoryInventoryReadApi().stock({ pageSize: 5 });
  return rows;
}

/** The checkbox name carries the lot, so two lots of one item differ. */
function pickName(line: StockLine) {
  return `Select ${line.item.code} ${line.lot?.code ?? '—'}`;
}

function inQuality(line: StockLine, change: Partial<StockLine>): StockLine {
  return { ...line, location: { ...line.location, code: 'QC-1', type: 'quality' }, ...change };
}

/** Released and blocked lines in quality, and a released line already in storage. */
async function stockInQuality() {
  const [first, second, third, fourth] = await sampleLines();
  if (!first || !second || !third || !fourth) {
    throw new Error('The sample has too few lines.');
  }
  return {
    released: inQuality(first, { status: 'available', onHand: { value: '12.500', unit: 'MTR' } }),
    alsoReleased: inQuality(second, { status: 'available' }),
    blocked: inQuality(third, { status: 'blocked' }),
    held: inQuality(fourth, { status: 'quality_hold' }),
  };
}

/** A read api whose stock lines can change between loads, as they do after a put-away. */
function readApiOver(getLines: () => readonly StockLine[]) {
  const api = new MemoryInventoryReadApi();
  vi.spyOn(api, 'stock').mockImplementation((query) =>
    new MemoryInventoryReadApi({
      labels: [],
      lines: getLines(),
      ledger: {},
      movements: [],
      putAwayQueue: [],
    }).stock(query),
  );
  return api;
}

/** A finder over the two sample places that keeps those whose code holds the search. */
const findSamplePlaces: PlaceFinder = (search) =>
  Promise.resolve({
    rows: storageLocations.filter((place) => place.label.includes(search ?? '')),
    nextPageToken: null,
  });

interface ScreenSetup {
  api: MemoryInventoryReadApi;
  putAway: InventoryCommandApi['putAway'];
  canSave: boolean;
  findPlaces: PlaceFinder;
}

function renderScreenWith({ api, putAway, canSave, findPlaces }: ScreenSetup) {
  return render(
    <UiKitProvider timeZone="UTC">
      <PutAwayScreen api={api} commands={{ putAway }} findPlaces={findPlaces} canSave={canSave} />
    </UiKitProvider>,
  );
}

function renderScreen(
  api: MemoryInventoryReadApi,
  putAway: InventoryCommandApi['putAway'],
  canSave = true,
) {
  return renderScreenWith({ api, putAway, canSave, findPlaces: findSamplePlaces });
}

async function chooseDestination(label: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Storage location' }));
  fireEvent.click(await screen.findByTitle(label));
}

async function putAwayTable() {
  return screen.findByRole('table', { name: 'Released stock to put away' });
}

describe('put-away screen', () => {
  it('#79 TC1 lists released stock in a quality location, not blocked or held stock', async () => {
    const stock = await stockInQuality();
    renderScreen(
      readApiOver(() => Object.values(stock)),
      vi.fn(),
    );

    const table = await putAwayTable();

    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(2);
    expect(within(table).getByText('12.500 m')).toBeInTheDocument();
    expect(within(table).getAllByText('QC-1')).toHaveLength(2);
    expect(within(table).getByText(stock.released.lot?.code ?? 'no lot')).toBeInTheDocument();
    expect(within(table).getByText(stock.alsoReleased.lot?.code ?? 'no lot')).toBeInTheDocument();
    expect(within(table).queryByText(stock.held.lot?.code ?? 'no lot')).toBeNull();
  });

  it('#79 TC2 sends one put-away with the whole quantity and one command id, and the lines leave', async () => {
    const stock = await stockInQuality();
    let lines: readonly StockLine[] = [stock.released, stock.alsoReleased];
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockImplementation(() => {
      lines = [];
      return Promise.resolve(placeResult);
    });
    renderScreen(
      readApiOver(() => lines),
      putAway,
    );
    await putAwayTable();

    fireEvent.click(screen.getByRole('checkbox', { name: pickName(stock.released) }));
    await chooseDestination('S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));

    expect(
      await screen.findByText('No released stock is waiting for put-away.'),
    ).toBeInTheDocument();
    expect(putAway).toHaveBeenCalledTimes(1);
    const [command] = putAway.mock.calls[0] ?? [];
    expect(command?.lines).toEqual([
      {
        stockKeyId: stock.released.stockKeyId,
        quantity: { value: '12.500', unit: 'MTR' },
        toLocationId: storageLocations[1]?.value,
      },
    ]);
    expect(command?.commandId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
  });

  it('#79 TC3 shows a refusal, keeps the lines and retries with the same command id', async () => {
    const stock = await stockInQuality();
    const putAway = vi
      .fn<InventoryCommandApi['putAway']>()
      .mockRejectedValueOnce(
        new InventoryCommandFailure({
          code: 'route_not_allowed',
          message: 'This route is closed.',
        }),
      )
      .mockResolvedValueOnce(placeResult);
    renderScreen(
      readApiOver(() => [stock.released]),
      putAway,
    );
    const table = await putAwayTable();
    fireEvent.click(screen.getByRole('checkbox', { name: pickName(stock.released) }));
    await chooseDestination('S-01');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));

    expect(await screen.findByText('This route is closed.')).toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(2);

    // The name briefly carries the spinner's label after a failed send.
    fireEvent.click(await screen.findByRole('button', { name: /Confirm put-away/ }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const sent = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command.commandId);
    expect(sent[1]).toBe(sent[0]);
  });

  it('#79 TC4 turns Confirm off until a line and a storage location are chosen', async () => {
    const stock = await stockInQuality();
    renderScreen(
      readApiOver(() => [stock.released]),
      vi.fn(),
    );
    await putAwayTable();
    const confirm = screen.getByRole('button', { name: 'Confirm put-away' });
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: pickName(stock.released) }));
    expect(confirm).toBeDisabled();

    await chooseDestination('S-01');
    expect(confirm).toBeEnabled();
  });

  it('#79 TC5 hides the actions from a user without the put-away save right', async () => {
    const stock = await stockInQuality();
    renderScreen(
      readApiOver(() => [stock.released]),
      vi.fn(),
      false,
    );
    await putAwayTable();

    expect(screen.queryByRole('button', { name: 'Confirm put-away' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Storage location' })).toBeNull();
  });

  it('#79 TC6 has no axe violations', async () => {
    const stock = await stockInQuality();
    const { container } = renderScreen(
      readApiOver(() => [stock.released]),
      vi.fn(),
    );
    await putAwayTable();

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});

const placeA = { value: '0199b2a0-7c31-7abc-8def-770000000011', label: 'A1-01' };
const placeB = { value: '0199b2a0-7c31-7abc-8def-770000000012', label: 'B2-01' };

function typeInDestination(text: string) {
  const box = screen.getByRole('combobox', { name: 'Storage location' });
  fireEvent.mouseDown(box);
  fireEvent.change(box, { target: { value: text } });
}

function renderWithFinder(findPlaces: PlaceFinder, putAway = vi.fn()) {
  return renderScreenWith({
    api: new MemoryInventoryReadApi(),
    putAway,
    canSave: true,
    findPlaces,
  });
}

describe('put-away destination picker', () => {
  it('PICK-04 TC1 the first page of places loads on open', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValue({ rows: [placeA, placeB], nextPageToken: null });
    renderWithFinder(find);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Storage location' }));

    expect(await screen.findByTitle('A1-01')).toBeInTheDocument();
    expect(screen.getByTitle('B2-01')).toBeInTheDocument();
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith(undefined, undefined);
  });

  it('PICK-04 TC2 typing part of a code lists only the places the finder returns', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: null });
    renderWithFinder(find);
    await screen.findByRole('combobox', { name: 'Storage location' });

    typeInDestination('A1');

    await waitFor(() => {
      expect(find).toHaveBeenLastCalledWith('A1', undefined);
    });
    await waitFor(() => {
      expect(screen.queryByTitle('B2-01')).toBeNull();
    });
    expect(screen.getByTitle('A1-01')).toBeInTheDocument();
  });

  it('PICK-04 TC3 Load more asks for the next page of the same search and adds no duplicates', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: 'next-1' })
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null });
    renderWithFinder(find);
    await screen.findByRole('combobox', { name: 'Storage location' });
    typeInDestination('A');

    fireEvent.click(await screen.findByTitle('Load more'));

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(find).toHaveBeenLastCalledWith('A', 'next-1');
    expect(screen.getAllByTitle('A1-01')).toHaveLength(1);
    expect(screen.queryByTitle('Load more')).toBeNull();
  });

  it('PICK-04 TC3 a failed search clears the list, so Load more is not offered for the old rows', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: 'next-1' })
      .mockRejectedValueOnce(new Error('offline'));
    renderWithFinder(find);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Storage location' }));
    await screen.findByTitle('A1-01');

    typeInDestination('Z');

    expect(await screen.findByText('Places could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTitle('A1-01')).toBeNull();
    expect(screen.queryByTitle('Load more')).toBeNull();
  });

  it('PICK-04 TC4 a chosen place stays on the field and in the command after a search leaves it out', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeB], nextPageToken: null })
      .mockResolvedValue({ rows: [placeB], nextPageToken: null });
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    const stock = await stockInQuality();
    renderScreenWith({
      api: readApiOver(() => [stock.released]),
      putAway,
      canSave: true,
      findPlaces: find,
    });
    await putAwayTable();
    await chooseDestination('A1-01');

    typeInDestination('B2');
    await waitFor(() => {
      expect(find).toHaveBeenLastCalledWith('B2', undefined);
    });
    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Storage location' }).parentElement,
    ).toHaveAttribute('title', 'A1-01');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Storage location' }), {
      key: 'Escape',
    });
    fireEvent.click(screen.getByRole('checkbox', { name: pickName(stock.released) }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(1);
    });
    expect(putAway.mock.calls[0]?.[0].lines[0]?.toLocationId).toBe(placeA.value);
  });

  it('PICK-04 TC5 a reply to an older search is ignored', async () => {
    const replies: ((rows: (typeof placeA)[]) => void)[] = [];
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [], nextPageToken: null })
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            replies.push((rows) => {
              resolve({ rows, nextPageToken: null });
            });
          }),
      );
    renderWithFinder(find);
    await screen.findByRole('combobox', { name: 'Storage location' });
    typeInDestination('A');
    await waitFor(() => {
      expect(find).toHaveBeenCalledTimes(2);
    });
    typeInDestination('B');
    await waitFor(() => {
      expect(find).toHaveBeenCalledTimes(3);
    });

    replies[1]?.([placeB]);
    replies[0]?.([placeA]);

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(screen.queryByTitle('A1-01')).toBeNull();
  });

  it('PICK-04 TC6 a failed search shows the load message, and typing again retries', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: null });
    renderWithFinder(find);

    expect(await screen.findByText('Places could not be loaded.')).toBeInTheDocument();

    typeInDestination('A');

    expect(await screen.findByTitle('A1-01')).toBeInTheDocument();
    expect(screen.queryByText('Places could not be loaded.')).toBeNull();
  });
});
