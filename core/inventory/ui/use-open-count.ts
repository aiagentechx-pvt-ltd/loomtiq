import { useState } from 'react';
import { openStockCountCommandSchema, stockCountLimits } from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { openCountFailureWords } from './open-count-failure';
import type { StockCountApi } from './stock-count-api';
import { useCountablePlaces, type CountablePlaceOption } from './use-countable-places';

export type { CountablePlaceOption };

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

export interface UseOpenCountOptions {
  api: StockCountApi;
  loadPlaces: () => Promise<readonly CountablePlaceOption[]>;
  /** Runs once the count is opened, before the dialog closes. */
  onOpened: () => void;
}

/** Loads countable places and sends one open command when the user confirms. */
export function useOpenCount({ api, loadPlaces, onOpened }: UseOpenCountOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { places, retryPlaces } = useCountablePlaces(loadPlaces);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [blind, setBlind] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function confirm() {
    const locationIds = sortedLocationIds([...picked]);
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

  function togglePlace(placeId: string) {
    setPicked((previous) => {
      const next = new Set(previous);
      if (!next.delete(placeId)) {
        next.add(placeId);
      }
      return next;
    });
  }

  return {
    places,
    picked,
    blind,
    failure,
    isBusy,
    canConfirm: picked.size > 0,
    togglePlace,
    setBlind,
    confirm,
    retryPlaces,
  };
}
