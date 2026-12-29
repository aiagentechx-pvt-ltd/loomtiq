import {
  moveHandlingUnitsCommandSchema,
  returnFromProductionCommandSchema,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { branchPlainDate } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { z } from 'zod';
import type { InventoryCommandApi } from './http-inventory-command-api';
import type { HandlingUnitApi } from './http-handling-unit-api';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';
import { usePageHeldCommand } from './use-page-held-command';

const attemptFields = {
  /** Names the stock and the bin for the person, also after a reload. */
  name: z.string(),
  /** An empty name is still read: a kept return must stop the next move of the same stock. */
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

async function postReturn(apis: ReturnApis, attempt: ReturnAttempt): Promise<void> {
  if (attempt.kind === 'unit') {
    await apis.unitCommands.returnUnitsFromProduction(attempt.command);
    return;
  }
  await apis.commands.returnFromProduction(attempt.command);
}

export interface UseReturnOptions {
  /** Undefined while the app gives no way to change stock: nothing is sent then. */
  apis: ReturnApis | undefined;
  onReturned: () => void;
  /** Called after a refusal: the stock may no longer be what the page shows. */
  onRefused?: () => void;
}

/** Returns the stock of one line from production. */
export function useReturnFromProduction({ apis, onReturned, onRefused }: UseReturnOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { ids, sendAttempt, failHere, openOn, page } = usePageHeldCommand<
    ReturnAttempt,
    Pick<ReturnAttempt, 'name'>,
    unknown,
    ChosenStock
  >({
    place: 'inventory.returnFromProduction',
    schema: returnAttemptSchema,
    post: apis && ((attempt) => postReturn(apis, attempt)),
    aboutOf: ({ name }) => ({ name }),
    onSaved: () => onReturned(),
    onRefused,
  });

  /** Sends what the person entered, or the return that has no answer yet. */
  async function confirm(stock: ChosenStock, quantity: string, place: ReturnPlace) {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const draft = { stock, quantity, place, businessDate, commandIdFor: ids.commandIdFor };
    const built = stock.line.handlingUnit === null ? lineAttempt(draft) : unitAttempt(draft);
    const attempt = page.unanswered ?? built;
    if (attempt === undefined) {
      const words = t('inventory.movementList.return.error.invalid');
      failHere({ name: lineTitle(stock.line) }, words);
      return;
    }
    await sendAttempt(attempt);
  }

  return { ...page, open: openOn, confirm };
}

export type Returner = ReturnType<typeof useReturnFromProduction>;
