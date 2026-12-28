import { useCallback } from 'react';
import type { HandlingUnitView } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { holdOffReason, stockOffReason, useHoldReasons } from './hold-reasons';
import type { UnitActions } from './unit-card';
import { awaitsQuality } from './unit-lines';
import type { SentHold } from './use-hold-unit';
import type { SentMove } from './use-move-unit';
import { useUnitStep, type SavedChange } from './use-unit-step';

/** The change just made of the unit on the card, with the words for it. */
export interface SavedCardChange extends SavedChange {
  doneKey: MessageKey;
}

/** What a person can do with the unit on the card: the open step, and why an action is off. */
export function useUnitActions(connection: Reachability, rereadCard: () => void) {
  const move = useUnitStep<SentMove>(rereadCard);
  const hold = useUnitStep<SentHold>(rereadCard);
  const { reasons, readAgainIfFailed } = useHoldReasons(connection);

  const moveOffReason = (unit: HandlingUnitView): MessageKey | undefined => {
    if (unit.location === null) return 'floor.lookup.move.off.noPlace';
    if (awaitsQuality(unit)) return 'floor.lookup.move.off.quality';
    if (move.isForbidden) return 'floor.lookup.move.forbidden';
    return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
  };
  const forgetLastSaved = () => {
    move.forgetLastSaved();
    hold.forgetLastSaved();
  };
  const savedChange = (): SavedCardChange | undefined => {
    if (move.lastSaved) return { ...move.lastSaved, doneKey: 'floor.lookup.move.done' };
    return hold.lastSaved && { ...hold.lastSaved, doneKey: 'floor.lookup.hold.done' };
  };

  const { forgetUnanswered } = hold;
  /**
   * With nothing available left, a hold without an answer has landed or can change nothing. Kept, it
   * would be sent again after a release, and its old answer would read as a new hold.
   */
  const unitRead = useCallback(
    (unit: HandlingUnitView) => {
      if (stockOffReason(unit) !== undefined) forgetUnanswered(unit.id);
    },
    [forgetUnanswered],
  );

  return {
    unitRead,
    moveStep: move.step,
    holdStep: hold.step,
    holdReasons: reasons,
    savedChange: savedChange(),
    /** Another card opens: what was done to the last one is over. */
    cardChanged: () => {
      forgetLastSaved();
      readAgainIfFailed();
    },
    /** `onStart` runs when a step takes over the screen. */
    actionsFor: (unit: HandlingUnitView, onStart: () => void): UnitActions => {
      const openStep = (start: (unit: HandlingUnitView) => void) => {
        onStart();
        forgetLastSaved();
        start(unit);
      };
      return {
        move: { onPress: () => openStep(move.start), offReasonKey: moveOffReason(unit) },
        hold: {
          onPress: () => openStep(hold.start),
          offReasonKey: holdOffReason(unit, { isForbidden: hold.isForbidden, connection, reasons }),
        },
      };
    },
  };
}
