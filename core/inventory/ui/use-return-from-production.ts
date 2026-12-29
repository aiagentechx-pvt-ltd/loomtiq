import { useState } from 'react';
import {
  moveHandlingUnitsCommandSchema,
  returnFromProductionCommandSchema,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { z } from 'zod';
import { InventoryCommandFailure, type InventoryCommandApi } from './http-inventory-command-api';
import type { HandlingUnitApi } from './http-handling-unit-api';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';

const returnAttemptSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('line'),
    name: z.string(),
    command: returnFromProductionCommandSchema,
  }),
  z.object({
    kind: z.literal('unit'),
    name: z.string(),
    command: moveHandlingUnitsCommandSchema,
  }),
]);
type ReturnAttempt = z.output<typeof returnAttemptSchema>;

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
  toLocationId: string;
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
        toLocationId: draft.toLocationId,
      },
    ],
  };
  return returnAttemptSchema.safeParse({
    kind: 'line',
    name: lineTitle(line),
    command: { ...body, commandId: draft.commandIdFor(JSON.stringify(body)) },
  }).data;
}

function unitAttempt(draft: ReturnDraft): ReturnAttempt | undefined {
  const handlingUnitId = draft.stock.line.handlingUnit?.id;
  if (handlingUnitId === undefined) return undefined;
  const body = {
    businessDate: draft.businessDate,
    sourceDocument: null,
    lines: [{ handlingUnitId, toLocationId: draft.toLocationId }],
  };
  return returnAttemptSchema.safeParse({
    kind: 'unit',
    name: lineTitle(draft.stock.line),
    command: { ...body, commandId: draft.commandIdFor(JSON.stringify(body)) },
  }).data;
}

function failureWords(error: unknown, notJudgedWords: (error: unknown) => string): string {
  return error instanceof InventoryCommandFailure ? error.message : notJudgedWords(error);
}

async function postReturn(
  apis: {
    commands: Pick<InventoryCommandApi, 'returnFromProduction'>;
    unitCommands: Pick<HandlingUnitApi, 'returnUnitsFromProduction'>;
  },
  attempt: ReturnAttempt,
): Promise<void> {
  if (attempt.kind === 'unit') {
    await apis.unitCommands.returnUnitsFromProduction(attempt.command);
    return;
  }
  await apis.commands.returnFromProduction(attempt.command);
}

/** Sends one return and keeps it, with its command id, while its answer is not known. */
export function useReturnFromProduction({
  stock,
  commands,
  unitCommands,
  onReturned,
}: {
  stock: ChosenStock;
  commands: Pick<InventoryCommandApi, 'returnFromProduction'>;
  unitCommands: Pick<HandlingUnitApi, 'returnUnitsFromProduction'>;
  onReturned: (name: string) => void;
}) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    // One place per record: the return of another line is neither offered nor sent here.
    place: `inventory.returnFromProduction:${stock.line.handlingUnit?.id ?? stock.line.stockKeyId}`,
    schema: returnAttemptSchema,
  });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function sendReturn(quantity: string, toLocationId: string) {
    const draft = {
      stock,
      quantity,
      toLocationId,
      businessDate: branchPlainDate(new Date(), timeZone),
      commandIdFor: ids.commandIdFor,
    };
    const built = stock.line.handlingUnit === null ? lineAttempt(draft) : unitAttempt(draft);
    const attempt = held ?? (toLocationId === '' ? undefined : built);
    if (attempt === undefined) {
      setFailure(t('inventory.movementList.return.error.invalid'));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await send(attempt, (sent) => postReturn({ commands, unitCommands }, sent));
      ids.finish();
      onReturned(attempt.name);
    } catch (error) {
      setFailure(failureWords(error, notJudgedWords));
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    failure,
    held,
    offer,
    isLocked: busy || held !== null,
    sendReturn,
    drop: () => {
      dropOffer();
      setFailure(null);
    },
  };
}
