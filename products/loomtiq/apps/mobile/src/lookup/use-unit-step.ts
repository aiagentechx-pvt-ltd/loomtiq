import { useCallback, useRef, useState } from 'react';
import type { HandlingUnitView } from '@loomtiq/contracts';

/** A change of a unit that the server saved. */
export interface SavedChange {
  /** The server said only that an earlier send was saved. */
  wasAlreadySaved: boolean;
}

/** What an open step of the lookup needs: the unit it changes, and where it reports. */
export interface UnitStep<Sent> {
  unit: HandlingUnitView;
  /**
   * The commands sent whose outcome is not known, by unit. The lookup keeps them while it is open:
   * the same body, with the same `commandId`, is the only one the step may send for that unit until
   * the server answers (rule 11), or until the unit's card shows that it has nothing left to do.
   */
  unanswered: Map<string, Sent>;
  back: () => void;
  onSaved: (change: SavedChange) => void;
  onForbidden: () => void;
}

/** One step of the lookup, such as a move: for which unit it is open, and what it last came to. `rereadCard` reads the unit's card again. */
export function useUnitStep<Sent>(rereadCard: () => void) {
  const [unit, setUnit] = useState<HandlingUnitView>();
  const [lastSaved, setLastSaved] = useState<SavedChange>();
  const [isForbidden, setIsForbidden] = useState(false);
  const unanswered = useRef(new Map<string, Sent>());

  const back = () => {
    setUnit(undefined);
    rereadCard();
  };
  const step: UnitStep<Sent> | undefined = unit && {
    unit,
    unanswered: unanswered.current,
    back,
    onSaved: (change) => {
      setLastSaved(change);
      back();
    },
    onForbidden: () => {
      setIsForbidden(true);
      back();
    },
  };

  return {
    /** What the open step needs, or nothing while the card is shown. */
    step,
    start: setUnit,
    /** Only for when the unit's card shows that its command has nothing left to do: the next send is a new one. */
    forgetUnanswered: useCallback((unitId: string) => {
      unanswered.current.delete(unitId);
    }, []),
    /** The change just made, of the unit whose card is shown. */
    lastSaved,
    forgetLastSaved: () => setLastSaved(undefined),
    /** The app cannot read its permissions, so the server's first refusal turns the action off. */
    isForbidden,
  };
}
