import { useState } from 'react';
import { openStockCountCommandSchema, stockCountLimits } from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId, type SelectOption } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { openCountFailureWords } from './open-count-failure';
import type { StockCountApi } from './stock-count-api';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';

type Messages = ReturnType<typeof useMessages>;

function sortedLocationIds(locationIds: readonly string[]): string[] {
  return [...locationIds].sort();
}

function intentKey(locationIds: readonly string[], blind: boolean): string {
  return JSON.stringify({ blind, locationIds: sortedLocationIds(locationIds) });
}

function openCountValidationWords(
  issues: { path: readonly PropertyKey[]; code: string }[],
  t: Messages,
): string {
  for (const issue of issues) {
    if (issue.path[0] === 'locationIds' && issue.code === 'too_big') {
      return t('inventory.stockCount.open.error.tooManyPlaces', {
        max: stockCountLimits.placesMax,
      });
    }
  }
  return t('inventory.stockCount.open.error.invalid');
}

/** The places chosen so far, by id with their code, in the order they were added. */
function usePickedPlaces(options: readonly SelectOption<string>[]) {
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());

  function addPlace(placeId: string) {
    const label = options.find((option) => option.value === placeId)?.label;
    if (label === undefined) {
      return;
    }
    setPicked((previous) => new Map(previous).set(placeId, label));
  }

  function removePlace(placeId: string) {
    setPicked((previous) => {
      const next = new Map(previous);
      next.delete(placeId);
      return next;
    });
  }

  return { picked, addPlace, removePlace };
}

export interface UseOpenCountOptions {
  api: StockCountApi;
  /** Finds the places a count may cover, one page at a time. */
  findPlaces: PlaceFinder;
  /** Runs once the count is opened, before the dialog closes. */
  onOpened: () => void;
}

/** Finds countable places by search and sends one open command when the user confirms. */
export function useOpenCount({ api, findPlaces, onOpened }: UseOpenCountOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const places = usePlaceSearch(findPlaces, undefined);
  const { picked, addPlace, removePlace } = usePickedPlaces(places.options);
  const [blind, setBlind] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function confirm() {
    const locationIds = sortedLocationIds([...picked.keys()]);
    const command = openStockCountCommandSchema.safeParse({
      commandId: ids.commandIdFor(intentKey(locationIds, blind)),
      businessDate: branchPlainDate(new Date(), timeZone),
      locationIds,
      itemIds: [],
      blind,
    });
    if (!command.success) {
      setFailure(openCountValidationWords(command.error.issues, t));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await api.open(command.data);
      ids.finish();
      onOpened();
    } catch (error) {
      setFailure(openCountFailureWords(error, t));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    places,
    picked,
    blind,
    failure,
    isBusy,
    canConfirm: picked.size > 0,
    addPlace,
    removePlace,
    setBlind,
    confirm,
  };
}
