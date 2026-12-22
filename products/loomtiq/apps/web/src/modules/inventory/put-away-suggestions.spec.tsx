import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PutAwaySuggestion } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  type HandlingUnitApi,
  type InventoryCommandApi,
  type PlaceRuleApi,
} from '@loomtiq/inventory/ui';
import {
  changeTo,
  findSamplePlaces,
  looseName,
  looseRow,
  looseRowOf,
  palletName,
  palletSuggestion,
  pick,
  placeResult,
  putAwayTable,
  readApiOver,
  renderScreenWith,
  rowOf,
  storageLocations,
  unitResult,
  unitRow,
} from './put-away-screen-fixtures';

afterEach(cleanup);

function suggesting(suggestions: PutAwaySuggestion[]) {
  return { suggest: vi.fn<PlaceRuleApi['suggest']>().mockResolvedValue(suggestions) };
}

function render(placeRules: ReturnType<typeof suggesting>) {
  const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
  const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
  renderScreenWith({
    api: readApiOver(() => [unitRow, looseRow]),
    putAway,
    putAwayUnits,
    canSave: true,
    findPlaces: findSamplePlaces,
    placeRules,
  });
  return { putAway, putAwayUnits };
}

describe('put-away suggested bin', () => {
  it('RCK-10 TC1 each pallet shows its suggested bin and the reasons in words, read once for the page', async () => {
    const placeRules = suggesting([palletSuggestion]);
    render(placeRules);
    const table = await putAwayTable();

    await waitFor(() => {
      expect(within(rowOf(table, 'PAL-1')).getByText('S-01')).toBeInTheDocument();
    });

    expect(
      within(rowOf(table, 'PAL-1')).getByText('Zone takes this stock · Has room'),
    ).toBeVisible();
    expect(within(looseRowOf(table)).getByText('Suggestions cover pallets only')).toBeVisible();
    expect(placeRules.suggest).toHaveBeenCalledTimes(1);
    expect(placeRules.suggest).toHaveBeenCalledWith({
      handlingUnitIds: [unitRow.handlingUnit.id],
      without: [],
    });
  });

  it('RCK-10 TC2 Accept suggestions sends one command per group, each with its own id and the suggested bin', async () => {
    const { putAway, putAwayUnits } = render(suggesting([palletSuggestion]));
    await putAwayTable();
    await screen.findByText('Zone takes this stock · Has room');
    pick(palletName);
    pick(looseName);

    expect(
      screen.getByText('A picked row has no suggested place: choose one with Change.'),
    ).toBeVisible();
    await changeTo(looseName, 'S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Accept suggestions (2)' }));

    await waitFor(() => {
      expect(putAwayUnits).toHaveBeenCalledTimes(1);
    });
    expect(putAway).toHaveBeenCalledTimes(1);
    const unitCommand = putAwayUnits.mock.calls[0]?.[0];
    const lineCommand = putAway.mock.calls[0]?.[0];
    expect(unitCommand?.lines).toEqual([
      { handlingUnitId: unitRow.handlingUnit.id, toLocationId: storageLocations[0]?.value },
    ]);
    expect(lineCommand?.lines).toEqual([
      expect.objectContaining({
        stockKeyId: looseRow.stockKeyId,
        toLocationId: storageLocations[1]?.value,
      }),
    ]);
    expect(unitCommand?.commandId).not.toBe(lineCommand?.commandId);
  });

  it('RCK-10 TC3 a place_zone_mismatch shows on its row and the row keeps its choice', async () => {
    const { putAwayUnits } = render(suggesting([palletSuggestion]));
    putAwayUnits.mockRejectedValueOnce(
      new InventoryCommandFailure({
        code: 'place_zone_mismatch',
        message: 'The zone of this place does not take stock in this status.',
        field: 'lines.0.toLocationId',
      }),
    );
    await putAwayTable();
    pick(palletName);
    await changeTo(palletName, 'S-02');

    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));

    const table = await putAwayTable();
    await waitFor(() => {
      expect(
        within(rowOf(table, 'PAL-1')).getByText(
          'The zone of this place does not take stock in this status.',
        ),
      ).toBeVisible();
    });
    expect(within(rowOf(table, 'PAL-1')).getByText('S-02')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: `Select ${palletName}` })).toBeChecked();
  });

  it('RCK-10 TC4 a pallet with no place says why, and Change still works', async () => {
    render(suggesting([{ ...palletSuggestion, place: null, noPlace: 'every_place_full' }]));
    const table = await putAwayTable();

    expect(await within(table).findByText('Every place that takes it is full')).toBeVisible();
    await changeTo(palletName, 'S-02');

    expect(within(rowOf(table, 'PAL-1')).getByText('S-02')).toBeVisible();
  });
});
