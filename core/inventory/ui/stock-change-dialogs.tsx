import { useEffect, useRef, useState } from 'react';
import { StockChanges } from './stock-changes';
import type { MoveWarning } from './move-stock-dialog';
import type { HoldReasonRead } from './use-hold-reasons';
import type { PlaceFinder } from './use-place-search';
import type { StockChanger } from './use-stock-change';

/** What the dialogs need from the host to find a place and to warn before a move. */
interface ChangeDialogSetup {
  findPlaces: PlaceFinder;
  moveWarning?: (stockKeyId: string) => Promise<MoveWarning | undefined>;
}

/**
 * Reads the host's warning for the line whose Move dialog is opening. The dialog waits until that
 * read settles, so the person sees the warning before Move can be pressed.
 */
function useMoveWarning(changes: ChangeDialogSetup, changer: StockChanger) {
  const stockKeyId =
    changer.opened?.action === 'move' ? changer.opened.stock.line.stockKeyId : null;
  const readWarning = useRef(changes.moveWarning);
  readWarning.current = changes.moveWarning;
  const [warning, setWarning] = useState<MoveWarning | undefined>();
  const [ready, setReady] = useState(true);

  useEffect(() => {
    const read = readWarning.current;
    if (stockKeyId === null || read === undefined) {
      setWarning(undefined);
      setReady(true);
      return;
    }
    let cancelled = false;
    setWarning(undefined);
    setReady(false);
    void read(stockKeyId).then(
      (next) => {
        if (cancelled) return;
        setWarning(next);
        setReady(true);
      },
      () => {
        // The host turns a failed read into its own text. A rejection still lets the person move.
        if (cancelled) return;
        setWarning(undefined);
        setReady(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [stockKeyId]);

  return { warning, ready };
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
  const moveWarning = useMoveWarning(changes, changer);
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
