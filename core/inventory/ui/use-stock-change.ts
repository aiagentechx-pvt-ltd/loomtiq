import { useState } from 'react';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved } from '@loomtiq/write/envelope';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { lineTitle } from './line-title';
import {
  postStockChange,
  stockChangeAttemptOf,
  stockChangeAttemptSchema,
  type ChosenStock,
  type StockAction,
  type StockChange,
  type StockChangeApis,
  type StockChangeAttempt,
} from './stock-change-commands';

/** What the last change left to say, with what it was and the name of the stock. */
type StockChangeOutcome =
  | { kind: 'done'; action: StockAction; name: string }
  | { kind: 'failed'; action: StockAction; name: string; words: string }
  | null;

/** The dialog that is open, and the stock it is about. */
interface OpenedChange {
  action: StockAction;
  stock: ChosenStock;
}

export interface UseStockChangeOptions {
  /** Undefined while the app gives no way to change stock: nothing is sent then. */
  apis: StockChangeApis | undefined;
  /** Called after a change with the line to show next, or null when that is not known. */
  onChanged: (stockKeyId: string | null) => void;
  /** Called after a refusal: the stock may no longer be what the page shows. */
  onRefused: () => void;
}

/** Sends one change at a time and keeps it, with its command id, while its answer is not known. */
function useChangeSend({ apis, onChanged, onRefused }: UseStockChangeOptions) {
  const {
    held: unanswered,
    offer,
    send,
    dropOffer,
    notJudgedWords,
  } = useHeldCommand({
    place: 'inventory.stock',
    schema: stockChangeAttemptSchema,
  });
  const [outcome, setOutcome] = useState<StockChangeOutcome>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function sendChange(attempt: StockChangeAttempt) {
    if (apis === undefined) return;
    const { action, name } = attempt;
    setOutcome(null);
    setIsBusy(true);
    try {
      const stockKeyId = await send(attempt, (sent) => postStockChange(apis, sent));
      setOutcome({ kind: 'done', action, name });
      onChanged(stockKeyId);
    } catch (error) {
      const isRefused = error instanceof InventoryCommandFailure;
      const words = isRefused ? error.message : notJudgedWords(error);
      setOutcome({ kind: 'failed', action, name, words });
      if (isRefused) onRefused();
      if (isAlreadySaved(error)) onChanged(null);
    } finally {
      setIsBusy(false);
    }
  }

  return { unanswered, offer, dropOffer, outcome, setOutcome, isBusy, sendChange };
}

/**
 * Moves, holds or releases the stock of one line. The page owns this, not the dialog: a change whose
 * answer was lost is kept after the dialog closes, and is sent again with the same command id.
 */
export function useStockChange({ apis, onChanged, onRefused }: UseStockChangeOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [opened, setOpened] = useState<OpenedChange | null>(null);
  const { unanswered, offer, dropOffer, outcome, setOutcome, isBusy, sendChange } = useChangeSend({
    apis,
    onChanged: (stockKeyId) => {
      ids.finish();
      setOpened(null);
      onChanged(stockKeyId);
    },
    onRefused,
  });

  /** Sends what the person entered, or the change that has no answer yet. */
  async function confirm(stock: ChosenStock, change: StockChange) {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const attempt = unanswered ?? stockChangeAttemptOf({ stock, change, businessDate, ids });
    if (attempt === undefined) {
      const { action } = change;
      const words = t(`inventory.detail.${action}.error.invalid`);
      setOutcome({ kind: 'failed', action, name: lineTitle(stock.line), words });
      return;
    }
    await sendChange(attempt);
  }

  return {
    /** The open dialog, or null. */
    opened,
    open: (action: StockAction, stock: ChosenStock) => {
      setOutcome(null);
      setOpened({ action, stock });
    },
    close: () => {
      // The answer of a running change belongs to this dialog, not to the next one.
      if (isBusy) return;
      setOpened(null);
      // Without an answer the words stay: the notice on the page offers to send the change again.
      if (unanswered === null) setOutcome(null);
    },
    outcome,
    dismissOutcome: () => setOutcome(null),
    isBusy,
    /** The change whose answer was lost, or null. No other change starts before it is settled. */
    unanswered,
    offer,
    confirm,
    sendAgain: async () => {
      if (unanswered !== null) await sendChange(unanswered);
    },
    drop: () => {
      dropOffer();
      setOutcome(null);
    },
  };
}

export type StockChanger = ReturnType<typeof useStockChange>;
