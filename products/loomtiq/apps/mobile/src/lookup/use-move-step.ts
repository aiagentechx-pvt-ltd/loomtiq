import { useRef, useState } from 'react';
import type { HandlingUnitView } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import type { SavedMove, UnansweredMoves } from './use-move-unit';

/** Which unit the lookup is moving, and what the last move came to. `rereadCard` reads the unit's card again. */
export function useMoveStep(connection: Reachability, rereadCard: () => void) {
  const [moving, setMoving] = useState<HandlingUnitView>();
  const [lastMove, setLastMove] = useState<SavedMove>();
  const [forbidden, setForbidden] = useState(false);
  const unanswered = useRef<UnansweredMoves>(new Map());

  const leave = () => {
    setMoving(undefined);
    rereadCard();
  };
  /** A move can be answered after the worker left its step: another unit's step then stays open. */
  const onMoved = (move: SavedMove) => {
    setLastMove(move);
    setMoving((current) => (current?.id === move.unitId ? undefined : current));
    rereadCard();
  };
  /** The app cannot read its permissions, so the server's first refusal turns the action off. */
  const onForbidden = () => {
    setForbidden(true);
    leave();
  };

  return {
    /** What the open step needs, or nothing while the card is shown. */
    step: moving && {
      unit: moving,
      back: leave,
      unanswered: unanswered.current,
      onMoved,
      onForbidden,
    },
    lastMove,
    start: (unit: HandlingUnitView) => {
      setLastMove(undefined);
      setMoving(unit);
    },
    forgetLastMove: () => setLastMove(undefined),
    /** Why this unit cannot be moved, or nothing when the action is on. */
    offReasonFor: (unit: HandlingUnitView): MessageKey | undefined => {
      if (unit.location === null) return 'floor.lookup.move.off.noPlace';
      if (forbidden) return 'floor.lookup.move.forbidden';
      return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
    },
  };
}
