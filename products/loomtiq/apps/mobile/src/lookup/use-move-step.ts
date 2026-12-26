import { useRef, useState } from 'react';
import type { HandlingUnitView } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { awaitsQuality } from './unit-lines';
import type { SavedMove, UnansweredMoves } from './use-move-unit';

/** Which unit the lookup is moving, and what the last move came to. `rereadCard` reads the unit's card again. */
export function useMoveStep(connection: Reachability, rereadCard: () => void) {
  const [movingUnit, setMovingUnit] = useState<HandlingUnitView>();
  const [lastMove, setLastMove] = useState<SavedMove>();
  const [isMoveForbidden, setIsMoveForbidden] = useState(false);
  const unanswered = useRef<UnansweredMoves>(new Map());

  const leave = () => {
    setMovingUnit(undefined);
    rereadCard();
  };
  const onMoved = (move: SavedMove) => {
    setLastMove(move);
    leave();
  };
  /** The app cannot read its permissions, so the server's first refusal turns the action off. */
  const onForbidden = () => {
    setIsMoveForbidden(true);
    leave();
  };

  return {
    /** What the open step needs, or nothing while the card is shown. */
    step: movingUnit && {
      unit: movingUnit,
      back: leave,
      unanswered: unanswered.current,
      onMoved,
      onForbidden,
    },
    /** The move just made, of the unit whose card is shown. */
    lastMove,
    start: (unit: HandlingUnitView) => {
      setLastMove(undefined);
      setMovingUnit(unit);
    },
    forgetLastMove: () => setLastMove(undefined),
    /** Why this unit cannot be moved, or nothing when the action is on. */
    offReasonFor: (unit: HandlingUnitView): MessageKey | undefined => {
      if (unit.location === null) return 'floor.lookup.move.off.noPlace';
      if (awaitsQuality(unit)) return 'floor.lookup.move.off.quality';
      if (isMoveForbidden) return 'floor.lookup.move.forbidden';
      return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
    },
  };
}
