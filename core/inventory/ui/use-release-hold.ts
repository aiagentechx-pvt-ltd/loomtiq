import { useState } from 'react';
import {
  releaseReservationsCommandSchema,
  type ReleaseReservationsCommand,
} from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { MaterialRequestApi } from './material-request-api';

/** The reason stored with a release from the board. The mockup asks for no other reason. */
const boardReleaseReason = 'plan_changed';

export interface UseReleaseHoldOptions {
  api: MaterialRequestApi;
  /** Runs once the hold is released. */
  onReleased: () => void;
  /** Runs when the server refuses the release. The holds and the board are read again. */
  onRefused: () => void;
}

/** Sends one release for the hold the planner confirmed, and sends the same one again if its answer was lost. */
export function useReleaseHold({ api, onReleased, onRefused }: UseReleaseHoldOptions) {
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<ReleaseReservationsCommand>();
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  function newCommand(reservationId: string): ReleaseReservationsCommand | undefined {
    return releaseReservationsCommandSchema.safeParse({
      commandId: ids.commandIdFor(reservationId),
      reasonCode: boardReleaseReason,
      reservationIds: [reservationId],
    }).data;
  }

  async function confirm(reservationId: string) {
    const command = held ?? newCommand(reservationId);
    if (command === undefined) {
      setFailure(t('inventory.allocation.holds.releaseInvalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await send(command, (sent) => api.release(sent));
      ids.finish();
      onReleased();
    } catch (error) {
      if (!(error instanceof InventoryCommandFailure)) {
        setFailure(notJudgedWords(error));
        return;
      }
      setFailure(error.message);
      ids.finish();
      onRefused();
    } finally {
      setIsBusy(false);
    }
  }

  return {
    failure,
    isBusy,
    heldReservationId: held?.reservationIds[0] ?? null,
    confirm,
    clearFailure: () => setFailure(null),
  };
}
