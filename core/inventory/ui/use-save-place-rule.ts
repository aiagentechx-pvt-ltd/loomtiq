import { useState } from 'react';
import {
  placeRuleLimits,
  savePlaceRuleCommandSchema,
  type SavePlaceRuleCommand,
} from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { PlaceRuleApi } from './http-place-rule-api';
import type { PlaceRuleDraft } from './place-rule-draft';

/** The write API's code for a save made on an old version. */
const STALE_VERSION_CODE = 'WRITE-003';

/** The dialog's zone choice for a place that takes any status. */
export const noZoneValue = '';

type Messages = ReturnType<typeof useMessages>;

interface SaveFailure {
  words: string;
  /** The version is old: saving again would be refused the same way. */
  isStale: boolean;
}

function refusalOf(error: InventoryCommandFailure, t: Messages): SaveFailure {
  if (error.code === STALE_VERSION_CODE) {
    return {
      words: t('inventory.placeRules.dialog.error.stale', { message: error.message }),
      isStale: true,
    };
  }
  return { words: error.message, isStale: false };
}

export interface UseSavePlaceRuleOptions {
  api: PlaceRuleApi;
  rule: PlaceRuleDraft;
  onSaved: () => void;
}

/** What the person typed, as one save command on the version the list returned (null for a first rule). */
export function useSavePlaceRule({ api, rule, onSaved }: UseSavePlaceRuleOptions) {
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<SavePlaceRuleCommand>();
  const [zone, setZone] = useState(rule.zoneKey ?? noZoneValue);
  const [capacity, setCapacity] = useState<number | null>(rule.capacityUnits);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function confirm() {
    if (held !== null) {
      await save(held);
      return;
    }
    const zoneKey = zone === noZoneValue ? null : zone;
    const command = savePlaceRuleCommandSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify({ zoneKey, capacity, version: rule.version })),
      locationId: rule.locationId,
      expectedVersion: rule.version,
      zoneKey,
      capacityUnits: capacity,
    });
    if (command.success) {
      await save(command.data);
    } else {
      setFailure({
        words: t('inventory.placeRules.dialog.error.invalid', {
          max: placeRuleLimits.capacityUnitsMax,
        }),
        isStale: false,
      });
    }
  }

  async function save(command: SavePlaceRuleCommand) {
    setFailure(null);
    setIsBusy(true);
    try {
      await send(command, (sent) => api.save(sent));
      ids.finish();
      onSaved();
    } catch (error) {
      setFailure(
        error instanceof InventoryCommandFailure
          ? refusalOf(error, t)
          : { words: notJudgedWords(error), isStale: false },
      );
    } finally {
      setIsBusy(false);
    }
  }

  return {
    zone,
    setZone,
    capacity,
    setCapacity,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
  };
}
