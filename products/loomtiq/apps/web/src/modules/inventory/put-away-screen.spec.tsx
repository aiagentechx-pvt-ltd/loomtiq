import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  MoveHandlingUnitsCommand,
  MoveHandlingUnitsResult,
  PlaceResult,
  PutAwayCommand,
  PutAwayQueuePage,
  PutAwayQueueRow,
} from '@loomtiq/contracts';
import {
  inventorySample,
  InventoryCommandFailure,
  MemoryInventoryReadApi,
  PutAwayScreen,
  type HandlingUnitApi,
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
const unitResult: MoveHandlingUnitsResult = {
  commandId: '0199b2a0-7c31-7abc-8def-880000000003',
  movementId: '0199b2a0-7c31-7abc-8def-880000000004',
  lineIds: [],
  lines: [],
};

const receivingPlace = {
  id: '0199b2a0-7c31-7abc-8def-770000000090',
  code: 'RCV-1',
  path: 'Receiving / RCV-1',
};
const sampleContent = {
  item: { id: '0199b2a0-7c31-7abc-8def-770000000091', code: 'ITEM-100', name: 'Packing film' },
  lot: { id: '0199b2a0-7c31-7abc-8def-770000000092', code: 'LOT-1' },
  quantity: { value: '24.000000', unit: 'MTR' },
};
const rowBase: Pick<
  PutAwayQueueRow,
  'bucket' | 'location' | 'contents' | 'contentsMore' | 'lastMovementAt'
> = {
  bucket: 'released',
  location: receivingPlace,
  contents: [sampleContent],
  contentsMore: 0,
  lastMovementAt: '2026-11-01T09:00:00.000Z',
};

const unitRow: PutAwayQueueRow = {
  ...rowBase,
  kind: 'handling_unit',
  rowKey: 'handling_unit:u1',
  handlingUnit: { id: '0199b2a0-7c31-7abc-8def-770000000093', code: 'PAL-1', typeKey: 'pallet' },
  unitCount: 2,
  contentsMore: 2,
};
const looseRow: PutAwayQueueRow = {
  ...rowBase,
  kind: 'stock_line',
  rowKey: 'stock_line:k1',
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000094',
  contents: [
    {
      ...sampleContent,
      item: { ...sampleContent.item, code: 'ITEM-200', name: 'Corrugated board' },
      lot: null,
      quantity: { value: '7.500000', unit: 'PCE' },
    },
  ],
};
const inspectionRow: PutAwayQueueRow = {
  ...looseRow,
  rowKey: 'stock_line:k2',
  bucket: 'to_inspection',
};
const heldRow: PutAwayQueueRow = { ...unitRow, rowKey: 'handling_unit:u2', bucket: 'qc_hold' };

function routeClosed() {
  return new InventoryCommandFailure({
    code: 'route_not_allowed',
    message: 'This route is closed.',
  });
}

/** A put-away the server refuses the first time and accepts after. */
function refusedOnce() {
  return vi
    .fn<InventoryCommandApi['putAway']>()
    .mockRejectedValueOnce(routeClosed())
    .mockResolvedValueOnce(placeResult);
}

/** A read api whose queue can change between loads, as it does after a put-away. */
function readApiOver(getRows: () => readonly PutAwayQueueRow[]) {
  const api = new MemoryInventoryReadApi();
  vi.spyOn(api, 'putAwayQueue').mockImplementation((query) =>
    new MemoryInventoryReadApi({ ...inventorySample, putAwayQueue: getRows() }).putAwayQueue(query),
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
  putAwayUnits?: HandlingUnitApi['putAwayUnits'];
  canSave: boolean;
  findPlaces: PlaceFinder;
}

function renderScreenWith({ api, putAway, putAwayUnits, canSave, findPlaces }: ScreenSetup) {
  return render(
    <UiKitProvider timeZone="UTC">
      <PutAwayScreen
        api={api}
        commands={{ putAway }}
        {...(putAwayUnits === undefined ? {} : { unitCommands: { putAwayUnits } })}
        findPlaces={findPlaces}
        canSave={canSave}
      />
    </UiKitProvider>,
  );
}

function renderScreen(
  api: MemoryInventoryReadApi,
  commands: Partial<Pick<ScreenSetup, 'putAway' | 'putAwayUnits'>> = {},
  canSave = true,
) {
  return renderScreenWith({
    api,
    putAway: vi.fn(),
    putAwayUnits: vi.fn(),
    ...commands,
    canSave,
    findPlaces: findSamplePlaces,
  });
}

async function chooseDestination(label: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Storage location' }));
  fireEvent.click(await screen.findByTitle(label));
}

async function pickBothAndConfirm() {
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
  await chooseDestination('S-01');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));
}

async function putAwayTable() {
  return screen.findByRole('table', { name: 'Pallets waiting for put-away' });
}

function closestRow(element: HTMLElement): HTMLElement {
  const row = element.closest('tr');
  if (row === null) {
    throw new Error('The element is not in a table row.');
  }
  return row;
}

function rowOf(table: HTMLElement, text: string): HTMLElement {
  return closestRow(within(table).getByText(text));
}

function looseRowOf(table: HTMLElement): HTMLElement {
  return closestRow(within(table).getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
}

function cellTexts(row: HTMLElement): (string | null)[] {
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

describe('put-away screen', () => {
  it('#717 TC1 opens on Released and counts the pallets of the open tab', async () => {
    renderScreen(new MemoryInventoryReadApi());

    expect(await screen.findByRole('heading', { name: 'Pallets ready (6)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Released' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    expect(await screen.findByRole('heading', { name: 'Pallets ready (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'QC hold' })).toHaveAttribute('aria-selected', 'true');
  });

  it('#717 TC2 shows no Pick and no destination bar on the QC hold tab', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow, inspectionRow, heldRow]));
    await putAwayTable();

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    const table = await putAwayTable();
    expect(await within(table).findByText('QC hold')).toBeInTheDocument();
    expect(within(table).queryByText('Waiting')).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Pick' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Storage location' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm put-away' })).toBeNull();
  });

  it('#717 TC3 a pallet row shows its code and type, contents, no bin yet, why and status', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    const table = await putAwayTable();

    const cells = cellTexts(rowOf(table, 'PAL-1'));

    expect(cells).toEqual([
      '',
      'PAL-1pallet',
      '1 unit · Packing film · LOT-1 + 2 more',
      '—',
      'No suggestion rules are set up yet',
      'Waiting',
    ]);
    expect(
      within(rowOf(table, 'PAL-1')).getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }),
    ).toBeInTheDocument();
  });

  it('#717 TC3 the units inside a pallet come from its unit count, and a lone pallet shows none', async () => {
    const lonePallet: PutAwayQueueRow = {
      ...unitRow,
      rowKey: 'handling_unit:u3',
      handlingUnit: {
        id: '0199b2a0-7c31-7abc-8def-770000000095',
        code: 'PAL-3',
        typeKey: 'pallet',
      },
      unitCount: 1,
    };
    renderScreen(readApiOver(() => [{ ...unitRow, unitCount: 4 }, lonePallet]));
    const table = await putAwayTable();

    expect(cellTexts(rowOf(table, 'PAL-1'))[2]).toBe('3 units · Packing film · LOT-1 + 2 more');
    expect(cellTexts(rowOf(table, 'PAL-3'))[2]).toBe('Packing film · LOT-1 + 2 more');
  });

  it('#717 TC4 a loose row shows a dash for the pallet and its own item, lot and quantity', async () => {
    renderScreen(readApiOver(() => [looseRow]));
    const table = await putAwayTable();

    const cells = cellTexts(looseRowOf(table));

    expect(cells).toEqual([
      '',
      '—',
      '7.500000 PCE · Corrugated board',
      '—',
      'No suggestion rules are set up yet',
      'Waiting',
    ]);
  });

  it('#717 TC5 a mixed pick sends the pallet and the loose line as two commands with their own ids', async () => {
    let rows: readonly PutAwayQueueRow[] = [unitRow, looseRow];
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockImplementation(() => {
      return Promise.resolve(unitResult);
    });
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockImplementation(() => {
      rows = [];
      return Promise.resolve(placeResult);
    });
    renderScreen(
      readApiOver(() => rows),
      { putAway, putAwayUnits },
    );
    await putAwayTable();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
    await chooseDestination('S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));

    expect(
      await screen.findByText('No released stock is waiting for put-away.'),
    ).toBeInTheDocument();
    const [unitCommand] = putAwayUnits.mock.calls[0] ?? [];
    const [stockCommand] = putAway.mock.calls[0] ?? [];
    expect(unitCommand?.lines).toEqual([
      {
        handlingUnitId: unitRow.kind === 'handling_unit' ? unitRow.handlingUnit.id : '',
        toLocationId: storageLocations[1]?.value,
      },
    ]);
    expect(stockCommand?.lines).toEqual([
      {
        stockKeyId: looseRow.kind === 'stock_line' ? looseRow.stockKeyId : '',
        quantity: { value: '7.500000', unit: 'PCE' },
        toLocationId: storageLocations[1]?.value,
      },
    ]);
    expect(unitCommand?.commandId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(stockCommand?.commandId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(stockCommand?.commandId).not.toBe(unitCommand?.commandId);
  });

  it('#717 TC5 a refusal keeps the rows, and the retry sends the same ids again', async () => {
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
    const putAway = refusedOnce();
    renderScreen(
      readApiOver(() => [unitRow, looseRow]),
      { putAway, putAwayUnits },
    );
    await putAwayTable();
    await pickBothAndConfirm();

    expect(await screen.findByText('This route is closed.')).toBeInTheDocument();
    expect(within(await putAwayTable()).getAllByRole('row')).toHaveLength(3);

    // The name briefly carries the spinner's label after a failed send.
    fireEvent.click(await screen.findByRole('button', { name: /Confirm put-away/ }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const unitIds = putAwayUnits.mock.calls.map(
      ([command]: [MoveHandlingUnitsCommand]) => command.commandId,
    );
    const stockIds = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command.commandId);
    expect(unitIds[1]).toBe(unitIds[0]);
    expect(stockIds[1]).toBe(stockIds[0]);
  });

  it('#717 TC5 a changed destination after a refusal sends a new command id', async () => {
    const putAway = refusedOnce();
    renderScreen(
      readApiOver(() => [looseRow]),
      { putAway },
    );
    await putAwayTable();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
    await chooseDestination('S-01');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));
    await screen.findByText('This route is closed.');

    await chooseDestination('S-02');
    fireEvent.click(await screen.findByRole('button', { name: /Confirm put-away/ }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const [first, second] = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command);
    expect(second?.commandId).not.toBe(first?.commandId);
    expect(second?.lines[0]?.toLocationId).toBe(storageLocations[1]?.value);
  });

  it('#717 TC5 a new put-away after a successful one gets a fresh command id', async () => {
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    renderScreen(
      readApiOver(() => [looseRow]),
      { putAway },
    );
    await putAwayTable();
    await chooseDestination('S-01');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm put-away' }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm put-away/ }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const ids = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command.commandId);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it('#717 TC5 after the pallets moved and the loose line was refused, the moved row is gone and Confirm waits', async () => {
    let rows: readonly PutAwayQueueRow[] = [unitRow, looseRow];
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockImplementation(() => {
      rows = [looseRow];
      return Promise.resolve(unitResult);
    });
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockRejectedValue(routeClosed());
    renderScreen(
      readApiOver(() => rows),
      { putAway, putAwayUnits },
    );
    await putAwayTable();
    await pickBothAndConfirm();

    expect(await screen.findByText('This route is closed.')).toBeInTheDocument();
    const table = await putAwayTable();

    expect(within(table).queryByText('PAL-1')).toBeNull();
    expect(within(table).getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' })).toBeChecked();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm put-away/ }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    expect(putAwayUnits).toHaveBeenCalledTimes(1);
  });

  it('#717 TC6 without unit commands a pallet cannot be picked but a loose line can', async () => {
    renderScreenWith({
      api: readApiOver(() => [unitRow, looseRow]),
      putAway: vi.fn(),
      canSave: true,
      findPlaces: findSamplePlaces,
    });
    const table = await putAwayTable();

    expect(within(table).queryByRole('checkbox', { name: 'Select PAL-1 RCV-1' })).toBeNull();
    expect(
      within(table).getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }),
    ).toBeInTheDocument();
  });

  it('#717 TC7 shows no Pick and no destination bar without the put-away save right', async () => {
    renderScreen(
      readApiOver(() => [unitRow, looseRow]),
      {},
      false,
    );
    const table = await putAwayTable();

    expect(within(table).queryByRole('columnheader', { name: 'Pick' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Storage location' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm put-away' })).toBeNull();
  });

  it('#717 TC8 shows loading, empty, failed with Try again, and Load more', async () => {
    const waiting = new MemoryInventoryReadApi();
    vi.spyOn(waiting, 'putAwayQueue').mockReturnValue(new Promise(() => undefined));
    renderScreen(waiting);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    cleanup();

    renderScreen(readApiOver(() => []));
    expect(
      await screen.findByText('No released stock is waiting for put-away.'),
    ).toBeInTheDocument();
    cleanup();

    const failing = new MemoryInventoryReadApi();
    vi.spyOn(failing, 'putAwayQueue')
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() =>
        new MemoryInventoryReadApi().putAwayQueue({ bucket: 'released', pageSize: 50 }),
      );
    renderScreen(failing);
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await putAwayTable()).toBeInTheDocument();
    cleanup();

    const counts = { released: 2, to_inspection: 0, qc_hold: 0 };
    const paged = new MemoryInventoryReadApi();
    vi.spyOn(paged, 'putAwayQueue')
      .mockResolvedValueOnce({
        rows: [unitRow],
        nextPageToken: 'next',
        counts,
      } satisfies PutAwayQueuePage)
      .mockResolvedValueOnce({
        rows: [looseRow],
        nextPageToken: null,
        counts: { ...counts, released: 99 },
      });
    renderScreen(paged);
    await putAwayTable();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Corrugated board', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pallets ready (2)' })).toBeInTheDocument();
    expect(paged.putAwayQueue).toHaveBeenLastCalledWith(
      expect.objectContaining({ bucket: 'released', pageToken: 'next' }),
    );
  });

  it('#717 TC9 marks a picked row as selected', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    const table = await putAwayTable();
    const row = rowOf(table, 'PAL-1');
    expect(row).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(within(row).getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));

    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(looseRowOf(table)).toHaveAttribute('aria-selected', 'false');
  });

  it('#717 TC9 has no axe violations with a row picked', async () => {
    const { container } = renderScreen(readApiOver(() => [unitRow, looseRow]));
    await putAwayTable();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  it('#717 turns Confirm off until a row and a storage location are chosen', async () => {
    renderScreen(readApiOver(() => [looseRow]));
    await putAwayTable();
    const confirm = screen.getByRole('button', { name: 'Confirm put-away' });
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
    expect(confirm).toBeDisabled();

    await chooseDestination('S-01');
    expect(confirm).toBeEnabled();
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
    renderScreenWith({
      api: readApiOver(() => [looseRow]),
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
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }));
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
