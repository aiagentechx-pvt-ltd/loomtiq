import type { HandlingUnitView } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { holdOffReason, useHoldReasons } from './hold-reasons';
import type { UnitActions } from './unit-card';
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

  return {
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
      const starting = (start: (unit: HandlingUnitView) => void) => () => {
        onStart();
        forgetLastSaved();
        start(unit);
      };
      return {
        move: { onPress: starting(move.start), offReasonKey: moveOffReason(unit) },
        hold: {
          onPress: starting(hold.start),
          offReasonKey: holdOffReason(unit, { isForbidden: hold.isForbidden, connection, reasons }),
        },
      };
    },
  };
}
