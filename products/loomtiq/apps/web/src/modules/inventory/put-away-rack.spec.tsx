import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceRack } from '@loomtiq/contracts';
import { inventorySample, type PlaceFinder } from '@loomtiq/inventory/ui';
import {
  changeTo,
  looseName,
  looseRow,
  palletName,
  pick,
  putAwayTable,
  readApiOver,
  renderScreenWith,
  renderScreen,
  storageLocations,
  unitRow,
} from './put-away-screen-fixtures';

afterEach(cleanup);

const lockedPlace = { value: '0199b2a0-7c31-7abc-8def-770000000009', label: 'STO-A9' };

const findLockedPlace: PlaceFinder = () =>
  Promise.resolve({ rows: [lockedPlace], nextPageToken: null });

function rackApi() {
  const api = readApiOver(() => [unitRow, looseRow]);
  return { api, placeRack: vi.spyOn(api, 'placeRack') };
}

async function tiles() {
  return within(await screen.findByRole('list', { name: 'Places in the rack' })).getAllByRole(
    'listitem',
  );
}

function tileOf(items: readonly HTMLElement[], code: string): HTMLElement {
  const found = items.find((item) => item.textContent?.startsWith(code) === true);
  if (found === undefined) {
    throw new Error(`The rack shows no tile for ${code}.`);
  }
  return found;
}

const thirdPlace = { value: '0199b2a0-7c31-7abc-8def-770000000003', label: 'S-03' };

const findThreePlaces: PlaceFinder = () =>
  Promise.resolve({ rows: [...storageLocations, thirdPlace], nextPageToken: null });

describe('put-away rack card', () => {
  it('#777 TC1 shows the rack code, its parent and a tile per place with its state', async () => {
    const { api } = rackApi();
    renderScreen(api);
    await putAwayTable();
    expect(screen.getByText('Choose a place with Change to see its rack')).toBeInTheDocument();

    await changeTo(palletName, 'S-01');

    const items = await tiles();
    expect(screen.getByRole('heading', { name: 'Rack RACK-A' })).toBeInTheDocument();
    expect(screen.getByText('Main warehouse', { selector: '.lq-section-card-end' })).toBeVisible();
    expect(items).toHaveLength(inventorySample.placeRacks?.[0]?.places.length ?? -1);
    expect(tileOf(items, 'STO-A3')).toHaveTextContent('STO-A3Empty');
    expect(tileOf(items, 'STO-A3').getAttribute('style')).toContain('var(--lq-muted)');
    expect(tileOf(items, 'STO-A2')).toHaveTextContent('STO-A2Partly used');
    expect(tileOf(items, 'STO-A2').getAttribute('style')).toContain('var(--lq-tone-blue-soft)');
    expect(screen.getByText('Locked for count')).toBeInTheDocument();
  });

  it('#777 TC2 marks the chosen place, and only it', async () => {
    const { api } = rackApi();
    renderScreen(api);
    await putAwayTable();

    await changeTo(palletName, 'S-01');

    const marked = (await tiles()).filter((item) => item.hasAttribute('data-marked'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('STO-A1Chosenmarked');
    expect(marked[0]?.getAttribute('style')).toContain('var(--lq-tone-teal-strong)');
  });

  it('#777 TC3 a place locked for a count reads Count in amber, also when it is the chosen one', async () => {
    const { api } = rackApi();
    renderScreenWith({
      api,
      putAway: vi.fn(),
      putAwayUnits: vi.fn(),
      canSave: true,
      findPlaces: findLockedPlace,
    });
    await putAwayTable();

    await changeTo(palletName, lockedPlace.label);

    const items = await tiles();
    const locked = tileOf(items, 'STO-A9');
    expect(locked).toHaveTextContent('STO-A9Countmarked');
    expect(locked.getAttribute('style')).toContain('var(--lq-tone-amber-soft)');
    expect(items.filter((item) => item.getAttribute('style')?.includes('amber'))).toHaveLength(1);
  });

  it('#777 TC4 a failed read shows the error with Try again, and retry loads the rack', async () => {
    const { api, placeRack } = rackApi();
    placeRack.mockRejectedValueOnce(new Error('offline'));
    renderScreen(api);
    await putAwayTable();

    await changeTo(palletName, 'S-01');

    expect(await screen.findByText('The rack could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Places in the rack' })).toBeNull();
    expect(screen.getByText('Locked for count')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await tiles()).not.toHaveLength(0);
    expect(screen.queryByText('The rack could not be loaded.')).toBeNull();
    expect(placeRack).toHaveBeenCalledTimes(2);
  });

  it('#777 TC5 a place with no rack says so', async () => {
    const { api, placeRack } = rackApi();
    placeRack.mockResolvedValue({ rack: null, places: [] });
    renderScreen(api);
    await putAwayTable();

    await changeTo(palletName, 'S-01');

    expect(await screen.findByText('This place is not on a rack.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Places in the rack' })).toBeNull();
  });

  it('#777 TC6 reads once for each change of the chosen place and shows the latest one', async () => {
    const { api, placeRack } = rackApi();
    const rackNamed = (code: string): PlaceRack => ({
      rack: {
        id: storageLocations[0]?.value ?? '',
        code,
        name: code,
        path: code,
        parentName: null,
      },
      places: [],
    });
    let answerFirst: (rack: PlaceRack) => void = () => undefined;
    placeRack.mockImplementationOnce(
      () =>
        new Promise<PlaceRack>((resolve) => {
          answerFirst = resolve;
        }),
    );
    placeRack.mockResolvedValue(rackNamed('RACK-B'));
    renderScreen(api);
    await putAwayTable();

    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    answerFirst(rackNamed('RACK-A'));

    expect(await screen.findByRole('heading', { name: 'Rack RACK-B' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Rack RACK-A' })).toBeNull();
    });
    expect(placeRack.mock.calls).toEqual([
      [storageLocations[0]?.value],
      [storageLocations[1]?.value],
    ]);
  });

  it("#777 TC7 choosing again on an earlier row shows that row's place", async () => {
    const { api, placeRack } = rackApi();
    renderScreenWith({
      api,
      putAway: vi.fn(),
      putAwayUnits: vi.fn(),
      canSave: true,
      findPlaces: findThreePlaces,
    });
    await putAwayTable();

    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    await changeTo(palletName, thirdPlace.label);

    await waitFor(() => {
      expect(placeRack.mock.lastCall).toEqual([thirdPlace.value]);
    });
    const marked = (await tiles()).filter((item) => item.hasAttribute('data-marked'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('STO-A3Chosenmarked');
  });

  it('#777 TC8 a change of tab returns the card to its hint', async () => {
    const { api } = rackApi();
    renderScreen(api);
    await putAwayTable();
    await changeTo(palletName, 'S-01');
    await tiles();

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    expect(await screen.findByText('Choose a place with Change to see its rack')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Places in the rack' })).toBeNull();
  });

  it('#777 TC9 putting away the shown row returns the card to its hint', async () => {
    let rows = [unitRow, looseRow];
    const api = readApiOver(() => rows);
    renderScreen(api);
    await putAwayTable();
    pick(looseName);
    await changeTo(looseName, 'S-01');
    await tiles();
    rows = [unitRow];

    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));

    expect(await screen.findByText('Choose a place with Change to see its rack')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Places in the rack' })).toBeNull();
  });

  it('#777 TC10 putting away another row reads the shown rack again', async () => {
    let rows = [unitRow, looseRow];
    const api = readApiOver(() => rows);
    const placeRack = vi.spyOn(api, 'placeRack');
    renderScreen(api);
    await putAwayTable();
    pick(palletName);
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    await tiles();
    await waitFor(() => {
      expect(placeRack).toHaveBeenCalledTimes(2);
    });
    rows = [looseRow];

    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));

    await waitFor(() => {
      expect(placeRack).toHaveBeenCalledTimes(3);
    });
    expect(placeRack.mock.lastCall).toEqual([storageLocations[1]?.value]);
    expect(await tiles()).not.toHaveLength(0);
  });

  it("#778 TC1 opening an earlier row's Change again shows that row's rack", async () => {
    const { api, placeRack } = rackApi();
    renderScreen(api);
    await putAwayTable();
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    await waitFor(() => {
      expect(placeRack.mock.lastCall).toEqual([storageLocations[1]?.value]);
    });

    fireEvent.click(screen.getByRole('button', { name: `Change the place of ${palletName}` }));

    await waitFor(() => {
      expect(placeRack.mock.lastCall).toEqual([storageLocations[0]?.value]);
    });
    const marked = (await tiles()).filter((item) => item.hasAttribute('data-marked'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('STO-A1Chosenmarked');
  });

  it('#778 TC2 opening Change on a row with no place yet shows the hint', async () => {
    const { api } = rackApi();
    renderScreen(api);
    await putAwayTable();
    await changeTo(palletName, 'S-01');
    await tiles();

    fireEvent.click(screen.getByRole('button', { name: `Change the place of ${looseName}` }));

    expect(await screen.findByText('Choose a place with Change to see its rack')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Places in the rack' })).toBeNull();
  });
});
