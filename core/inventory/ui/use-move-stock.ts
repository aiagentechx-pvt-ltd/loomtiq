import { useState } from 'react';
import { z } from 'zod';
import {
  moveHandlingUnitsCommandSchema,
  transferCommandSchema,
  type HandlingUnitView,
  type StockLine,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved } from '@loomtiq/write/envelope';
import type { HandlingUnitApi } from './http-handling-unit-api';
import { InventoryCommandFailure, type InventoryCommandApi } from './http-inventory-command-api';
import { lineTitle } from './line-title';

/** What sends a move: loose stock by its line, a handling unit as a whole. */
export interface StockMoveApis {
  commands: Pick<InventoryCommandApi, 'transfer'>;
  unitCommands: Pick<HandlingUnitApi, 'transferUnits'>;
}

/** The line a person moves, with its handling unit as the server knows it; loose stock has none. */
export interface StockToMove {
  line: StockLine;
  unit: HandlingUnitView | null;
}

const movedStockSchema = z.object({
  /** Names the stock for the person, also after a reload. */
  name: z.string(),
  /** The line the person chose, to find where it went. */
  stockKeyId: z.string(),
});

/** One press of Move: the command to send, and the stock it is about. */
const moveAttemptSchema = z.discriminatedUnion('kind', [
  movedStockSchema.extend({ kind: z.literal('moveLine'), command: transferCommandSchema }),
  movedStockSchema.extend({ kind: z.literal('moveUnit'), command: moveHandlingUnitsCommandSchema }),
]);
type MoveAttempt = z.output<typeof moveAttemptSchema>;

interface MoveInput {
  /** The amount of loose stock; a handling unit goes whole. */
  quantity: string;
  toLocationId: string;
}

/** Which of the two commands the move is, with its line: one whole unit, or part of a loose line. */
function moveLinesOf({ line }: StockToMove, { quantity, toLocationId }: MoveInput) {
  if (line.handlingUnit !== null) {
    return {
      kind: 'moveUnit' as const,
      lines: [{ handlingUnitId: line.handlingUnit.id, toLocationId }],
    };
  }
  return {
    kind: 'moveLine' as const,
    lines: [
      {
        stockKeyId: line.stockKeyId,
        quantity: { value: quantity, unit: line.onHand.unit },
        toLocationId,
      },
    ],
  };
}

/** Sends the move and names the line where the stock now is. */
async function postMove(apis: StockMoveApis, attempt: MoveAttempt): Promise<string | null> {
  const { lines } =
    attempt.kind === 'moveLine'
      ? await apis.commands.transfer(attempt.command)
      : await apis.unitCommands.transferUnits(attempt.command);
  const moved = lines.find((line) => line.fromStockKeyId === attempt.stockKeyId);
  return moved?.toStockKeyId ?? null;
}

/** What the last move left to say, with the name of the stock it was about. */
type MoveOutcome =
  { kind: 'moved'; name: string } | { kind: 'failed'; name: string; words: string } | null;

/** The move command for what the person entered; undefined when it cannot be sent as it is. */
function moveAttemptOf(input: {
  stock: StockToMove;
  fields: MoveInput;
  businessDate: string;
  ids: ReturnType<typeof useIntentCommandId>;
}): MoveAttempt | undefined {
  const { stock, fields, businessDate, ids } = input;
  const { kind, lines } = moveLinesOf(stock, fields);
  return moveAttemptSchema.safeParse({
    kind,
    name: lineTitle(stock.line),
    stockKeyId: stock.line.stockKeyId,
    command: {
      commandId: ids.commandIdFor(JSON.stringify({ lines, businessDate })),
      businessDate,
      lines,
    },
  }).data;
}

export interface UseMoveStockOptions {
  /** Undefined for a person who may not move stock: nothing is sent then. */
  apis: StockMoveApis | undefined;
  /** Called after a move with the line where the stock now is, or null when that is not known. */
  onMoved: (stockKeyId: string | null) => void;
  /** Called after a refusal: the stock may no longer be what the page shows. */
  onRefused: () => void;
}

/** Sends one move at a time and keeps it, with its command id, while its answer is not known. */
function useMoveSend({ apis, onMoved, onRefused }: UseMoveStockOptions) {
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'inventory.stock',
    schema: moveAttemptSchema,
  });
  const [outcome, setOutcome] = useState<MoveOutcome>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function sendMove(attempt: MoveAttempt) {
    if (apis === undefined) return;
    setOutcome(null);
    setIsBusy(true);
    try {
      const stockKeyId = await send(attempt, (sent) => postMove(apis, sent));
      setOutcome({ kind: 'moved', name: attempt.name });
      onMoved(stockKeyId);
    } catch (error) {
      const isRefused = error instanceof InventoryCommandFailure;
      const words = isRefused ? error.message : notJudgedWords(error);
      setOutcome({ kind: 'failed', name: attempt.name, words });
      if (isRefused) onRefused();
      if (isAlreadySaved(error)) onMoved(null);
    } finally {
      setIsBusy(false);
    }
  }

  return { held, offer, dropOffer, outcome, setOutcome, isBusy, sendMove };
}

/**
 * Moves the stock of one line. The page owns this, not the dialog: a move whose answer was lost is
 * kept after the dialog closes, and is sent again with the same command id.
 */
export function useMoveStock({ apis, onMoved, onRefused }: UseMoveStockOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [stockToMove, setStockToMove] = useState<StockToMove | null>(null);
  const { held, offer, dropOffer, outcome, setOutcome, isBusy, sendMove } = useMoveSend({
    apis,
    onMoved: (stockKeyId) => {
      ids.finish();
      setStockToMove(null);
      onMoved(stockKeyId);
    },
    onRefused,
  });

  /** Sends what the person entered, or the move that has no answer yet. */
  async function confirm(stock: StockToMove, fields: MoveInput) {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const attempt = held ?? moveAttemptOf({ stock, fields, businessDate, ids });
    if (attempt === undefined) {
      const words = t('inventory.detail.move.error.invalid');
      setOutcome({ kind: 'failed', name: lineTitle(stock.line), words });
      return;
    }
    await sendMove(attempt);
  }

  return {
    /** The stock the open dialog is about, or null while it is closed. */
    stockToMove,
    start: (stock: StockToMove) => {
      setOutcome(null);
      setStockToMove(stock);
    },
    close: () => {
      // The answer of a running move belongs to this dialog, not to the next one.
      if (isBusy) return;
      setStockToMove(null);
      // Without an answer the words stay: the notice on the page offers to send the move again.
      if (held === null) setOutcome(null);
    },
    outcome,
    dismissOutcome: () => setOutcome(null),
    isBusy,
    /** The move whose answer was lost, or null. No other move starts before it is settled. */
    held,
    offer,
    confirm,
    sendAgain: async () => {
      if (held !== null) await sendMove(held);
    },
    drop: () => {
      dropOffer();
      setOutcome(null);
    },
  };
}

export type StockMover = ReturnType<typeof useMoveStock>;
