import { useState } from 'react';
import {
  moveHandlingUnitsCommandSchema,
  returnFromProductionCommandSchema,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved } from '@loomtiq/write/envelope';
import { z } from 'zod';
import { InventoryCommandFailure, type InventoryCommandApi } from './http-inventory-command-api';
import type { HandlingUnitApi } from './http-handling-unit-api';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';

const attemptFields = {
  /** Names the stock and the bin for the person, also after a reload. */
  name: z.string(),
  placeName: z.string(),
};

const returnAttemptSchema = z.discriminatedUnion('kind', [
  z.object({
    ...attemptFields,
    kind: z.literal('line'),
    command: returnFromProductionCommandSchema,
  }),
  z.object({
    ...attemptFields,
    kind: z.literal('unit'),
    command: moveHandlingUnitsCommandSchema,
  }),
]);
export type ReturnAttempt = z.output<typeof returnAttemptSchema>;

/** The bin the person chose, with the name the picker showed. */
export interface ReturnPlace {
  id: string;
  name: string;
}

/** What sends a return: loose stock by its line, a handling unit as a whole. */
export interface ReturnApis {
  commands: Pick<InventoryCommandApi, 'returnFromProduction'>;
  unitCommands: Pick<HandlingUnitApi, 'returnUnitsFromProduction'>;
}

/** What the last return left to say, with the name of the stock. */
type ReturnOutcome =
  { kind: 'done'; name: string } | { kind: 'failed'; name: string; words: string } | null;

function quantityFits(quantity: string, onHand: string): boolean {
  try {
    return compareDecimal(quantity, '0') > 0 && compareDecimal(quantity, onHand) <= 0;
  } catch {
    // Text that is not a decimal is refused on the screen, not sent.
    return false;
  }
}

interface ReturnDraft {
  stock: ChosenStock;
  quantity: string;
  place: ReturnPlace;
  businessDate: string;
  commandIdFor: (intent: string) => string;
}

function lineAttempt(draft: ReturnDraft): ReturnAttempt | undefined {
  const { line } = draft.stock;
  const trimmed = draft.quantity.trim();
  if (!quantityFits(trimmed, line.onHand.value)) return undefined;
  const body = {
    businessDate: draft.businessDate,
    sourceDocument: null,
    lines: [
      {
        stockKeyId: line.stockKeyId,
        quantity: { value: trimmed, unit: line.onHand.unit },
        toLocationId: draft.place.id,
      },
    ],
  };
  return returnAttemptSchema.safeParse({
    kind: 'line',
    name: lineTitle(line),
    placeName: draft.place.name,
    command: { ...body, commandId: draft.commandIdFor(JSON.stringify(body)) },
  }).data;
}

function unitAttempt(draft: ReturnDraft): ReturnAttempt | undefined {
  const handlingUnitId = draft.stock.line.handlingUnit?.id;
  if (handlingUnitId === undefined) return undefined;
  const body = {
    businessDate: draft.businessDate,
    sourceDocument: null,
    lines: [{ handlingUnitId, toLocationId: draft.place.id }],
  };
  return returnAttemptSchema.safeParse({
    kind: 'unit',
    name: lineTitle(draft.stock.line),
    placeName: draft.place.name,
    command: { ...body, commandId: draft.commandIdFor(JSON.stringify(body)) },
  }).data;
}

function failureWords(error: unknown, notJudgedWords: (error: unknown) => string): string {
  return error instanceof InventoryCommandFailure ? error.message : notJudgedWords(error);
}

async function postReturn(apis: ReturnApis, attempt: ReturnAttempt): Promise<void> {
  if (attempt.kind === 'unit') {
    await apis.unitCommands.returnUnitsFromProduction(attempt.command);
    return;
  }
  await apis.commands.returnFromProduction(attempt.command);
}

/** Sends one return at a time and keeps it, with its command id, while its answer is not known. */
function useReturnSend(apis: ReturnApis, onSettled: () => void) {
  const {
    held: unanswered,
    offer,
    send,
    dropOffer,
    notJudgedWords,
  } = useHeldCommand({ place: 'inventory.returnFromProduction', schema: returnAttemptSchema });
  const [outcome, setOutcome] = useState<ReturnOutcome>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function sendAttempt(attempt: ReturnAttempt) {
    const { name } = attempt;
    setOutcome(null);
    setIsBusy(true);
    try {
      await send(attempt, (sent) => postReturn(apis, sent));
      setOutcome({ kind: 'done', name });
      onSettled();
    } catch (error) {
      setOutcome({ kind: 'failed', name, words: failureWords(error, notJudgedWords) });
      if (isAlreadySaved(error)) onSettled();
    } finally {
      setIsBusy(false);
    }
  }

  return { unanswered, offer, dropOffer, outcome, setOutcome, isBusy, sendAttempt };
}

/**
 * Returns the stock of one line from production. The page owns this, not the dialog: a return whose
 * answer was lost stays after the dialog closes, and nothing else starts before it is settled.
 */
export function useReturnFromProduction(apis: ReturnApis, onReturned: () => void) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [opened, setOpened] = useState<ChosenStock | null>(null);
  const { unanswered, offer, dropOffer, outcome, setOutcome, isBusy, sendAttempt } = useReturnSend(
    apis,
    () => {
      ids.finish();
      setOpened(null);
      onReturned();
    },
  );

  /** Sends what the person entered, or the return that has no answer yet. */
  async function confirm(stock: ChosenStock, quantity: string, place: ReturnPlace) {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const draft = { stock, quantity, place, businessDate, commandIdFor: ids.commandIdFor };
    const built = stock.line.handlingUnit === null ? lineAttempt(draft) : unitAttempt(draft);
    const attempt = unanswered ?? built;
    if (attempt === undefined) {
      const words = t('inventory.movementList.return.error.invalid');
      setOutcome({ kind: 'failed', name: lineTitle(stock.line), words });
      return;
    }
    await sendAttempt(attempt);
  }

  return {
    /** The stock of the open dialog, or null. */
    opened,
    open: (stock: ChosenStock) => {
      setOutcome(null);
      setOpened(stock);
    },
    close: () => {
      if (isBusy) return;
      setOpened(null);
      // Without an answer the words stay: the notice on the page offers to send the return again.
      if (unanswered === null) setOutcome(null);
    },
    outcome,
    dismissOutcome: () => setOutcome(null),
    isBusy,
    /** The return whose answer was lost, or null. */
    unanswered,
    offer,
    confirm,
    sendAgain: async () => {
      if (unanswered !== null) await sendAttempt(unanswered);
    },
    drop: () => {
      dropOffer();
      setOutcome(null);
    },
  };
}

export type Returner = ReturnType<typeof useReturnFromProduction>;
