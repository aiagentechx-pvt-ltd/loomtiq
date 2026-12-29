import { useEffect, useRef, useState } from 'react';
import type { MoveWarning } from './move-stock-dialog';
import type { ChosenStock } from './stock-change-commands';
import type { StockChanger } from './use-stock-change';

/**
 * Reads the warning to show before stock is moved, for every stock key that moves. A result of
 * undefined leaves the move dialog as it is. The host builds the text; inventory does not
 * interpret it.
 */
export type MoveWarningRead = (stockKeyIds: readonly string[]) => Promise<MoveWarning | undefined>;

/**
 * Later than the page's own 5-second check. The page turns a slow read into "could not check".
 * This only stops holding Move if that read never comes back.
 */
const WARNING_BACKSTOP_MS = 10000;

/** A handling unit moves whole: its own lines and those of the units nested in it. */
function stockKeysMovedWith({ line, unit }: ChosenStock): string[] {
  const unitLines = unit === null ? [] : [...unit.contents, ...unit.nestedContents];
  return [...new Set([line, ...unitLines].map((moved) => moved.stockKeyId))];
}

/**
 * Reads the host's warning for the line whose Move dialog is open. The dialog opens at once.
 * Move stays off until the read for that line settles, or until the wait runs out.
 */
export function useMoveWarning(moveWarning: MoveWarningRead | undefined, changer: StockChanger) {
  const stock = changer.opened?.action === 'move' ? changer.opened.stock : null;
  const stockKeyId = stock?.line.stockKeyId ?? null;
  const readWarning = useRef<(() => ReturnType<MoveWarningRead>) | null>(null);
  readWarning.current =
    moveWarning === undefined || stock === null
      ? null
      : () => moveWarning(stockKeysMovedWith(stock));
  const [settled, setSettled] = useState<{
    stockKeyId: string;
    warning: MoveWarning | undefined;
  } | null>(null);

  useEffect(() => {
    const read = readWarning.current;
    if (stockKeyId === null || read === null) {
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
    void read().then(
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

  const waiting = readWarning.current !== null;
  const ready = !waiting || settled?.stockKeyId === stockKeyId;
  const warning = settled?.stockKeyId === stockKeyId ? settled.warning : undefined;
  return { warning, ready };
}
