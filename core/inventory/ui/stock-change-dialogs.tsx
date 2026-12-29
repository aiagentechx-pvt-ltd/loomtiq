import { StockChanges } from './stock-changes';
import type { HoldReasonRead } from './use-hold-reasons';
import { useMoveWarning, type MoveWarningRead } from './use-move-warning';
import type { PlaceFinder } from './use-place-search';
import type { StockChanger } from './use-stock-change';

/** What the dialogs need from the host to find a place and to warn before a move. */
interface ChangeDialogSetup {
  findPlaces: PlaceFinder;
  moveWarning?: MoveWarningRead;
}

/** The open move or hold dialog, after the host's warning for that move has been read. */
export function StockChangeDialogs({
  changes,
  changer,
  holdReasons,
}: {
  changes: ChangeDialogSetup;
  changer: StockChanger;
  holdReasons: HoldReasonRead;
}) {
  const moveWarning = useMoveWarning(changes.moveWarning, changer);
  return (
    <StockChanges
      changer={changer}
      findPlaces={changes.findPlaces}
      holdReasons={holdReasons}
      warning={moveWarning.warning}
      warningReady={moveWarning.ready}
    />
  );
}
