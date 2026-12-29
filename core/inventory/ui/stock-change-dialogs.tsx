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
 * Later than the page's own 5-second check. The page turns a slow read into "could not check".
 * This only stops holding Move if that read never comes back.
 */
const WARNING_BACKSTOP_MS = 10000;

/**
 * Reads the host's warning for the line whose Move dialog is open. The dialog opens at once.
 * Move stays off until the read for that stock key settles, or until the wait runs out.
 */
function useMoveWarning(changes: ChangeDialogSetup, changer: StockChanger) {
  const stockKeyId =
    changer.opened?.action === 'move' ? changer.opened.stock.line.stockKeyId : null;
  const readWarning = useRef(changes.moveWarning);
  readWarning.current = changes.moveWarning;
  const [settled, setSettled] = useState<{
    stockKeyId: string;
    warning: MoveWarning | undefined;
  } | null>(null);

  useEffect(() => {
    const read = readWarning.current;
    if (stockKeyId === null || read === undefined) {
      setSettled(null);
      return;
    }
    let cancelled = false;
    const finish = (warning: MoveWarning | undefined) => {
      if (cancelled) return;
      setSettled({ stockKeyId, warning });
    };
    // The host turns a read that stays open into its own text. This only stops holding Move.
    const timer = setTimeout(() => finish(undefined), WARNING_BACKSTOP_MS);
    void read(stockKeyId).then(
      (next) => {
        clearTimeout(timer);
        finish(next);
      },
      () => {
        clearTimeout(timer);
        finish(undefined);
      },
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stockKeyId]);

  const waiting = stockKeyId !== null && readWarning.current !== undefined;
  const ready = !waiting || settled?.stockKeyId === stockKeyId;
  const warning = settled?.stockKeyId === stockKeyId ? settled.warning : undefined;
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
