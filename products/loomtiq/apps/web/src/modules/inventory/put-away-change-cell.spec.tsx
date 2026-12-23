import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MoveHandlingUnitsCommand, PutAwayCommand, PutAwayQueueRow } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  MemoryInventoryReadApi,
  type HandlingUnitApi,
  type InventoryCommandApi,
  type PlaceFinder,
} from '@loomtiq/inventory/ui';
import {
  changeTo,
  heldRow,
  inspectionRow,
  looseName,
  looseRow,
  looseRowOf,
  palletName,
  pick,
  placeResult,
  putAwayTable,
  readApiOver,
  refusedOnce,
  renderScreen,
  renderScreenWith,
  rowOf,
  storageLocations,
  unitResult,
  unitRow,
} from './put-away-screen-fixtures';

afterEach(cleanup);

const changePalletName = `Change the place of ${palletName}`;
const changeLooseName = `Change the place of ${looseName}`;
const putAwaySelected = /Put away selected/;

const placeA = { value: '0199b2a0-7c31-7abc-8def-770000000011', label: 'A1-01' };
const placeB = { value: '0199b2a0-7c31-7abc-8def-770000000012', label: 'B2-01' };

function locationOf(index: number): string {
  const place = storageLocations[index];
  if (place === undefined) {
    throw new Error(`The sample has no place at ${index}.`);
  }
  return place.value;
}

/** Picks the pallet and the loose line, sends both to S-01 and presses Put away selected. */
async function pickBothAndPutAway() {
  pick(palletName);
  pick(looseName);
  await changeTo(palletName, 'S-01');
  await changeTo(looseName, 'S-01');
  fireEvent.click(screen.getByRole('button', { name: 'Put away selected (2)' }));
}

function renderWithFinder(findPlaces: PlaceFinder, putAway = vi.fn()) {
  return renderScreenWith({
    api: readApiOver(() => [looseRow]),
    putAway,
    canSave: true,
    findPlaces,
  });
}

describe('put-away Change cell', () => {
  it('#718 TC1 reads no places until Change opens the picker; PICK-04 TC1 the first page loads on open', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValue({ rows: [placeA, placeB], nextPageToken: null });
    renderWithFinder(find);
    await putAwayTable();
    expect(find).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: changeLooseName }));
    fireEvent.mouseDown(
      await screen.findByRole('combobox', { name: `Storage location for ${looseName}` }),
    );

    expect(await screen.findByTitle('A1-01')).toBeInTheDocument();
    expect(screen.getByTitle('B2-01')).toBeInTheDocument();
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith(undefined, undefined);
  });

  it('#718 TC1 PICK-04 TC2 typing part of a code lists only the places the finder returns', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: null });
    renderWithFinder(find);
    await putAwayTable();
    fireEvent.click(screen.getByRole('button', { name: changeLooseName }));
    const box = await screen.findByRole('combobox', { name: `Storage location for ${looseName}` });

    fireEvent.mouseDown(box);
    fireEvent.change(box, { target: { value: 'A1' } });

    await waitFor(() => {
      expect(find).toHaveBeenLastCalledWith('A1', undefined);
    });
    await waitFor(() => {
      expect(screen.queryByTitle('B2-01')).toBeNull();
    });
    expect(screen.getByTitle('A1-01')).toBeInTheDocument();
  });

  it('#718 TC1 PICK-04 TC3 Load more keeps the search, asks for the next page and adds no duplicates', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: 'next-1' })
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null });
    renderWithFinder(find);
    await putAwayTable();
    fireEvent.click(screen.getByRole('button', { name: changeLooseName }));
    const box = await screen.findByRole('combobox', {
      name: `Storage location for ${looseName}`,
    });
    fireEvent.mouseDown(box);
    fireEvent.change(box, { target: { value: 'A' } });

    fireEvent.click(await screen.findByTitle('Load more'));

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(find).toHaveBeenLastCalledWith('A', 'next-1');
    expect(screen.getAllByTitle('A1-01')).toHaveLength(1);
    expect(screen.queryByTitle('Load more')).toBeNull();
  });

  it('#718 TC1 a failed read shows the load message, and Try again reads the places again', async () => {
    const find = await openFailedPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByText('Places could not be loaded.')).toBeNull();
    });
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('#718 TC2 shows the chosen code in bold in that row only', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    const table = await putAwayTable();

    await changeTo(looseName, 'S-01');

    expect(within(looseRowOf(table)).getByText('S-01').tagName).toBe('B');
    expect(within(rowOf(table, 'PAL-1')).queryByText('S-01')).toBeNull();
    expect(
      screen.queryByRole('combobox', { name: `Storage location for ${looseName}` }),
    ).toBeNull();
  });

  it('#717 TC6 without unit commands a pallet has no Change and cannot be picked, and a loose line has', async () => {
    renderScreenWith({
      api: readApiOver(() => [unitRow, looseRow]),
      putAway: vi.fn(),
      canSave: true,
      findPlaces: vi.fn<PlaceFinder>(),
    });
    await putAwayTable();

    expect(screen.getByRole('button', { name: changeLooseName })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: changePalletName })).toBeNull();
  });
});

/** Opens the loose row's picker over a finder that fails once, then lists A1-01. */
async function openFailedPicker() {
  const find = vi
    .fn<PlaceFinder>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ rows: [placeA], nextPageToken: null });
  renderWithFinder(find);
  await putAwayTable();
  fireEvent.click(screen.getByRole('button', { name: changeLooseName }));
  expect(await screen.findByText('Places could not be loaded.')).toBeInTheDocument();
  return find;
}

/** Sends the loose row to S-01 and waits for the refusal the first call gets. */
async function putAwayRefusedOnce() {
  const putAway = refusedOnce();
  renderScreen(
    readApiOver(() => [looseRow]),
    { putAway },
  );
  await putAwayTable();
  pick(looseName);
  await changeTo(looseName, 'S-01');
  fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));
  await screen.findByText('This route is closed.');
  return putAway;
}

const pickerName = `Storage location for ${looseName}`;

async function openLoosePicker() {
  fireEvent.click(screen.getByRole('button', { name: changeLooseName }));
  const box = await screen.findByRole('combobox', { name: pickerName });
  fireEvent.mouseDown(box);
  return box;
}

function typeIn(box: HTMLElement, text: string) {
  fireEvent.mouseDown(box);
  fireEvent.change(box, { target: { value: text } });
}

describe('put-away Change picker', () => {
  it('PICK-04 TC3b (#718) a failed search clears the list, so Load more is not offered for old rows', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: 'next-1' })
      .mockRejectedValueOnce(new Error('offline'));
    renderWithFinder(find);
    await putAwayTable();
    const box = await openLoosePicker();
    await screen.findByTitle('A1-01');

    typeIn(box, 'Z');

    expect(await screen.findByText('Places could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTitle('A1-01')).toBeNull();
    expect(screen.queryByTitle('Load more')).toBeNull();
  });

  it('PICK-04 TC4 (#718) the chosen place stays on the field and in the command after a search leaves it out', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeA, placeB], nextPageToken: null })
      .mockResolvedValue({ rows: [placeB], nextPageToken: null });
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    renderWithFinder(find, putAway);
    await putAwayTable();
    await openLoosePicker();
    fireEvent.click(await screen.findByTitle('A1-01'));

    const box = await openLoosePicker();
    typeIn(box, 'B2');
    await waitFor(() => {
      expect(find).toHaveBeenLastCalledWith('B2', undefined);
    });

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(box.parentElement).toHaveAttribute('title', 'A1-01');
    fireEvent.keyDown(box, { key: 'Escape' });
    pick(looseName);
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(1);
    });
    expect(putAway.mock.calls[0]?.[0].lines[0]?.toLocationId).toBe(placeA.value);
  });

  it('#718 a picker opened again shows the chosen place by its code, whatever the first page holds', async () => {
    const find = vi
      .fn<PlaceFinder>()
      .mockResolvedValueOnce({ rows: [placeB], nextPageToken: null })
      .mockResolvedValueOnce({ rows: [placeA], nextPageToken: null })
      .mockResolvedValue({ rows: [placeB], nextPageToken: null });
    renderWithFinder(find);
    await putAwayTable();
    const box = await openLoosePicker();
    typeIn(box, 'A1');
    fireEvent.click(await screen.findByTitle('A1-01'));

    const reopened = await openLoosePicker();

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(reopened.parentElement).toHaveAttribute('title', 'A1-01');
  });

  it('PICK-04 TC5 (#718) a reply to an older search is ignored', async () => {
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
    await putAwayTable();
    const box = await openLoosePicker();
    typeIn(box, 'A');
    await waitFor(() => {
      expect(find).toHaveBeenCalledTimes(2);
    });
    typeIn(box, 'B');
    await waitFor(() => {
      expect(find).toHaveBeenCalledTimes(3);
    });

    replies[1]?.([placeB]);
    replies[0]?.([placeA]);

    expect(await screen.findByTitle('B2-01')).toBeInTheDocument();
    expect(screen.queryByTitle('A1-01')).toBeNull();
  });

  it('PICK-04 TC6 (#718) typing again after a failed search retries it', async () => {
    await openFailedPicker();

    typeIn(await screen.findByRole('combobox', { name: pickerName }), 'A');

    expect(await screen.findByTitle('A1-01')).toBeInTheDocument();
    expect(screen.queryByText('Places could not be loaded.')).toBeNull();
  });

  it('#718 only one row has its picker open at a time', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    await putAwayTable();

    fireEvent.click(screen.getByRole('button', { name: changePalletName }));
    expect(await screen.findAllByRole('combobox', { name: /^Storage location for/ })).toHaveLength(
      1,
    );
    fireEvent.click(screen.getByRole('button', { name: changeLooseName }));

    expect(await screen.findByRole('combobox', { name: pickerName })).toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: /^Storage location for/ })).toHaveLength(1);
  });

  it('#718 the focus goes back to Change once a place is chosen', async () => {
    renderScreen(readApiOver(() => [looseRow]));
    await putAwayTable();

    await changeTo(looseName, 'S-01');

    expect(screen.getByRole('button', { name: changeLooseName })).toHaveFocus();
  });

  it('#718 the Change column has a header, and only where rows can be changed', async () => {
    renderScreen(readApiOver(() => [looseRow, heldRow]));
    const table = await putAwayTable();
    expect(within(table).getByRole('columnheader', { name: 'Change' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    await waitFor(() => {
      expect(
        within(screen.getByRole('table')).queryByRole('columnheader', { name: 'Change' }),
      ).toBeNull();
    });
  });
});

describe('put-away footer', () => {
  it('#718 TC3 #717 stays off with its reason until a row and a place are chosen (Confirm off)', async () => {
    renderScreen(readApiOver(() => [looseRow]));
    await putAwayTable();
    const footer = screen.getByRole('button', { name: 'Put away selected (0)' });
    expect(footer).toBeDisabled();
    expect(screen.getByText('Pick at least one row.')).toBeInTheDocument();

    pick(looseName);

    expect(screen.getByRole('button', { name: 'Put away selected (1)' })).toBeDisabled();
    expect(
      screen.getByText('Choose a place with Change for every picked row.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Put away selected (1)' }),
    ).toHaveAccessibleDescription('Choose a place with Change for every picked row.');

    await changeTo(looseName, 'S-01');

    expect(screen.getByRole('button', { name: 'Put away selected (1)' })).toBeEnabled();
    expect(screen.queryByText('Choose a place with Change for every picked row.')).toBeNull();
  });

  it('#718 TC4 sends each row to its own place; #717 TC5 a mixed pick is two commands with their own ids', async () => {
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    renderScreen(
      readApiOver(() => [unitRow, looseRow]),
      { putAway, putAwayUnits },
    );
    await putAwayTable();

    pick(palletName);
    pick(looseName);
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (2)' }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(1);
    });
    const [unitCommand] = putAwayUnits.mock.calls[0] ?? [];
    const [stockCommand] = putAway.mock.calls[0] ?? [];
    expect(unitCommand?.lines).toEqual([
      {
        handlingUnitId: unitRow.handlingUnit.id,
        toLocationId: locationOf(0),
      },
    ]);
    expect(stockCommand?.lines).toEqual([
      {
        stockKeyId: looseRow.stockKeyId,
        quantity: { value: '7.500000', unit: 'PCE' },
        toLocationId: locationOf(1),
      },
    ]);
    expect(unitCommand?.commandId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(stockCommand?.commandId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(stockCommand?.commandId).not.toBe(unitCommand?.commandId);
  });

  it('#718 TC5 #717 TC5 a refusal keeps the rows, and the retry sends the same ids again', async () => {
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
    const putAway = refusedOnce();
    renderScreen(
      readApiOver(() => [unitRow, looseRow]),
      { putAway, putAwayUnits },
    );
    await putAwayTable();
    await pickBothAndPutAway();
    expect(await screen.findByText('This route is closed.')).toBeInTheDocument();
    expect(within(await putAwayTable()).getAllByRole('row')).toHaveLength(3);

    // The name briefly carries the spinner's label after a failed send.
    fireEvent.click(await screen.findByRole('button', { name: putAwaySelected }));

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

  it('#718 TC5 #717 TC5 after the pallet moved and the loose line was refused, the moved row is gone, the line stays picked, Confirm waits and the retry sends only the line with its first id', async () => {
    let rows: readonly PutAwayQueueRow[] = [unitRow, looseRow];
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockImplementation(() => {
      rows = [looseRow];
      return Promise.resolve(unitResult);
    });
    const putAway = refusedOnce();
    renderScreen(
      readApiOver(() => rows),
      { putAway, putAwayUnits },
    );
    await putAwayTable();
    await pickBothAndPutAway();
    expect(await screen.findByText('This route is closed.')).toBeInTheDocument();
    const table = await putAwayTable();
    await waitFor(() => {
      expect(within(table).queryByText('PAL-1')).toBeNull();
    });
    expect(screen.getByRole('checkbox', { name: `Select ${looseName}` })).toBeChecked();
    expect(putAway).toHaveBeenCalledTimes(1);

    fireEvent.click(await screen.findByRole('button', { name: putAwaySelected }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    expect(putAwayUnits).toHaveBeenCalledTimes(1);
    const stockIds = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command.commandId);
    expect(stockIds[1]).toBe(stockIds[0]);
    expect(await screen.findByText('Put-away complete (2 selected).')).toBeInTheDocument();
  });

  it('#967 TC1 after the pallet moved and the answer for the loose line was lost, the rows are locked and the next press, even after midnight, sends the same commands', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T23:59:00Z'));
    try {
      const otherLoose = { ...looseRow, rowKey: 'stock_line:k9' };
      let rows: readonly PutAwayQueueRow[] = [unitRow, looseRow];
      const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
      const putAway = vi.fn<InventoryCommandApi['putAway']>().mockImplementationOnce(() => {
        // Both moved on the server, so neither row comes back when the queue is read again.
        rows = [otherLoose];
        return Promise.reject(new TypeError('Failed to fetch'));
      });
      putAway.mockResolvedValueOnce(placeResult);
      renderScreen(
        readApiOver(() => rows),
        { putAway, putAwayUnits },
      );
      await putAwayTable();
      await pickBothAndPutAway();
      expect(
        await screen.findByText('The result is not known. Press again: sending it again is safe.'),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText('PAL-1')).toBeNull();
      });
      expect(await screen.findByRole('checkbox', { name: `Select ${looseName}` })).toBeDisabled();
      expect(screen.getByRole('button', { name: changeLooseName })).toBeDisabled();

      vi.setSystemTime(new Date('2026-12-19T00:01:00Z'));
      fireEvent.click(await screen.findByRole('button', { name: /Put away selected \(2\)/ }));

      expect(await screen.findByText('Put-away complete (2 selected).')).toBeInTheDocument();
      expect(putAwayUnits.mock.calls[1]).toEqual(putAwayUnits.mock.calls[0]);
      expect(putAway.mock.calls[1]).toEqual(putAway.mock.calls[0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('#718 TC5 a retry after the branch midnight sends a new command id with the new date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T23:59:00Z'));
    try {
      const putAway = await putAwayRefusedOnce();

      vi.setSystemTime(new Date('2026-12-19T00:01:00Z'));
      fireEvent.click(await screen.findByRole('button', { name: putAwaySelected }));

      await waitFor(() => {
        expect(putAway).toHaveBeenCalledTimes(2);
      });
      const [first, second] = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command);
      expect(first?.businessDate).toBe('2026-12-18');
      expect(second?.businessDate).toBe('2026-12-19');
      expect(second?.commandId).not.toBe(first?.commandId);
    } finally {
      vi.useRealTimers();
    }
  });

  it('#718 TC5 #717 TC5 a changed destination after a refusal sends a new command id', async () => {
    const putAway = await putAwayRefusedOnce();

    await changeTo(looseName, 'S-02');
    fireEvent.click(await screen.findByRole('button', { name: putAwaySelected }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const [first, second] = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command);
    expect(second?.commandId).not.toBe(first?.commandId);
    expect(second?.lines[0]?.toLocationId).toBe(locationOf(1));
  });

  it.each([
    ['handling_unit_move_required', 'Move the whole pallet.'],
    ['stock_frozen_by_count', 'The stock is frozen by a count.'],
    ['route_not_allowed', 'This route is closed.'],
  ])('#718 TC6 shows the %s refusal in an alert', async (code, message) => {
    const putAway = vi
      .fn<InventoryCommandApi['putAway']>()
      .mockRejectedValue(new InventoryCommandFailure({ code, message }));
    renderScreen(
      readApiOver(() => [looseRow]),
      { putAway },
    );
    await putAwayTable();
    pick(looseName);
    await changeTo(looseName, 'S-01');

    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));

    expect(await within(await screen.findByRole('alert')).findByText(message)).toBeInTheDocument();
    expect(within(await putAwayTable()).getAllByRole('row')).toHaveLength(2);
  });

  it('#718 TC7 shows the success alert and reads the queue again', async () => {
    let rows: readonly PutAwayQueueRow[] = [looseRow];
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockImplementation(() => {
      rows = [];
      return Promise.resolve(placeResult);
    });
    const api = readApiOver(() => rows);
    renderScreen(api, { putAway });
    await putAwayTable();
    pick(looseName);
    await changeTo(looseName, 'S-01');

    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));

    expect(await screen.findByText('Put-away complete (1 selected).')).toBeInTheDocument();
    expect(
      await screen.findByText('No released stock is waiting for put-away.'),
    ).toBeInTheDocument();
    expect(api.putAwayQueue).toHaveBeenCalledTimes(2);
  });

  it('#718 TC7 #717 TC5 a new put-away after a successful one gets a fresh command id', async () => {
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    renderScreen(
      readApiOver(() => [looseRow]),
      { putAway },
    );
    await putAwayTable();
    pick(looseName);
    await changeTo(looseName, 'S-01');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));
    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(await screen.findByRole('checkbox', { name: `Select ${looseName}` }));
    await changeTo(looseName, 'S-01');
    fireEvent.click(await screen.findByRole('button', { name: putAwaySelected }));

    await waitFor(() => {
      expect(putAway).toHaveBeenCalledTimes(2);
    });
    const ids = putAway.mock.calls.map(([command]: [PutAwayCommand]) => command.commandId);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it('#718 TC8 the To inspection and QC hold tabs have no Change and no footer', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow, inspectionRow, heldRow]));
    await putAwayTable();
    expect(screen.getAllByRole('button', { name: /^Change the place of/ }).length).toBeGreaterThan(
      0,
    );

    for (const tab of ['To inspection zone', 'QC hold']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      const table = await putAwayTable();
      await waitFor(() => {
        expect(within(table).queryByText('Waiting')).toBeNull();
      });

      expect(screen.queryByRole('button', { name: /^Change the place of/ })).toBeNull();
      expect(screen.queryByRole('button', { name: putAwaySelected })).toBeNull();
    }
  });

  it('#718 a read-only user has no Change and no footer', async () => {
    renderScreen(new MemoryInventoryReadApi(), {}, false);
    await putAwayTable();

    expect(screen.queryByRole('button', { name: /^Change the place of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: putAwaySelected })).toBeNull();
  });
});

describe('put-away rows that leave the queue', () => {
  it('#718 a row that left the queue and came back has no place and is not picked', async () => {
    const secondPallet: PutAwayQueueRow = {
      ...unitRow,
      rowKey: 'handling_unit:u3',
      handlingUnit: {
        ...unitRow.handlingUnit,
        id: unitRow.handlingUnit.id.replace(/3$/, '5'),
        code: 'PAL-2',
      },
    };
    let rows: readonly PutAwayQueueRow[] = [unitRow, secondPallet, looseRow];
    const queueAfterUnitMove: readonly (readonly PutAwayQueueRow[])[] = [
      [secondPallet, looseRow],
      [unitRow, looseRow],
    ];
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockImplementation(() => {
      rows = queueAfterUnitMove[putAwayUnits.mock.calls.length - 1] ?? rows;
      return Promise.resolve(unitResult);
    });
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockRejectedValue(
      new InventoryCommandFailure({
        code: 'route_not_allowed',
        message: 'This route is closed.',
      }),
    );
    renderScreen(
      readApiOver(() => rows),
      { putAway, putAwayUnits },
    );
    await putAwayTable();
    pick(palletName);
    pick(looseName);
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-01');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (2)' }));
    await waitFor(() => {
      expect(screen.queryByText('PAL-1')).toBeNull();
    });
    // No row is on the screen while the queue is read again.
    await screen.findByRole('checkbox', { name: 'Select PAL-2 RCV-1' });
    pick('PAL-2 RCV-1');
    await changeTo('PAL-2 RCV-1', 'S-02');

    fireEvent.click(await screen.findByRole('button', { name: 'Put away selected (2)' }));

    await waitFor(() => {
      expect(screen.getByText('PAL-1')).toBeInTheDocument();
    });
    expect(within(rowOf(await putAwayTable(), 'PAL-1')).queryByText('S-01')).toBeNull();
    expect(within(rowOf(await putAwayTable(), 'PAL-1')).getAllByRole('cell')[3]).toHaveTextContent(
      '—',
    );
    expect(screen.getByRole('checkbox', { name: `Select ${palletName}` })).not.toBeChecked();
    pick(palletName);
    expect(
      screen.getByText('Choose a place with Change for every picked row.'),
    ).toBeInTheDocument();
  });
});
