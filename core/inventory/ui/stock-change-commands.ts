import { z } from 'zod';
import {
  changeHandlingUnitStatusCommandSchema,
  changeStatusCommandSchema,
  holdReleasedReasonCode,
  moveHandlingUnitsCommandSchema,
  transferCommandSchema,
  type HandlingUnitView,
  type StockLine,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import type { useIntentCommandId } from '@loomtiq/ui/form';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import { lineTitle } from './line-title';

/** What sends a change: loose stock by its line, a handling unit as a whole. */
export interface StockChangeApis {
  commands: Pick<InventoryCommandApi, 'transfer' | 'changeStatus'>;
  unitCommands: Pick<HandlingUnitApi, 'transferUnits' | 'changeUnitStatus'>;
}

/** The chosen line, with its handling unit as the server knows it; loose stock has none. */
export interface ChosenStock {
  line: StockLine;
  unit: HandlingUnitView | null;
}

/** The lines that a change takes: a handling unit goes whole, with the units nested in it. */
export function linesTakenWith({ line, unit }: ChosenStock): StockLine[] {
  return unit === null ? [line] : [line, ...unit.contents, ...unit.nestedContents];
}

/** What the person entered. The quantity is of loose stock; a handling unit changes whole. */
export type StockChange =
  | { action: 'move'; quantity: string; toLocationId: string }
  | { action: 'hold'; quantity: string; reasonCode: string }
  | { action: 'release'; quantity: string };

export type StockAction = StockChange['action'];

const attemptFields = {
  action: z.enum(['move', 'hold', 'release']),
  /** Names the stock for the person, also after a reload. */
  name: z.string(),
  /** The line the person chose, to find where its stock went. */
  stockKeyId: z.string(),
  /** What that line held when the person chose it. */
  onHand: z.string(),
};

/** One press of Move, Put on hold or Release: the command to send, and the stock it is about. */
export const stockChangeAttemptSchema = z.discriminatedUnion('kind', [
  z.object({ ...attemptFields, kind: z.literal('moveLine'), command: transferCommandSchema }),
  z.object({
    ...attemptFields,
    kind: z.literal('moveUnit'),
    command: moveHandlingUnitsCommandSchema,
  }),
  z.object({
    ...attemptFields,
    kind: z.literal('statusLine'),
    command: changeStatusCommandSchema,
  }),
  z.object({
    ...attemptFields,
    kind: z.literal('statusUnit'),
    command: changeHandlingUnitStatusCommandSchema,
  }),
]);
export type StockChangeAttempt = z.output<typeof stockChangeAttemptSchema>;

type AttemptInput = z.input<typeof stockChangeAttemptSchema>;
/** Leaves the id and the date out of each command of a union. */
type WithoutIdAndDate<Command> = Command extends unknown
  ? Omit<Command, 'commandId' | 'businessDate'>
  : never;
/** What a change sends, without its id and date: each kind with the fields of its own command. */
type CommandParts = {
  [Kind in AttemptInput['kind']]: {
    kind: Kind;
    fields: WithoutIdAndDate<Extract<AttemptInput, { kind: Kind }>['command']>;
  };
}[AttemptInput['kind']];

/** The command of a change of a whole handling unit, without its id and date. */
function unitCommandOf(handlingUnitId: string, change: StockChange): CommandParts {
  switch (change.action) {
    case 'move':
      return {
        kind: 'moveUnit',
        fields: { lines: [{ handlingUnitId, toLocationId: change.toLocationId }] },
      };
    case 'hold':
      return {
        kind: 'statusUnit',
        fields: { change: 'hold', reasonCode: change.reasonCode, lines: [{ handlingUnitId }] },
      };
    case 'release':
      return { kind: 'statusUnit', fields: { change: 'release', lines: [{ handlingUnitId }] } };
  }
}

/** The command of a change of part or all of a loose line, without its id and date. */
function lineCommandOf(line: StockLine, change: StockChange): CommandParts {
  const taken = {
    stockKeyId: line.stockKeyId,
    quantity: { value: change.quantity, unit: line.onHand.unit },
  };
  switch (change.action) {
    case 'move':
      return {
        kind: 'moveLine',
        fields: { lines: [{ ...taken, toLocationId: change.toLocationId }] },
      };
    case 'hold':
      return {
        kind: 'statusLine',
        fields: {
          reasonCode: change.reasonCode,
          lines: [{ ...taken, toStatus: 'quality_hold', toStatusReason: change.reasonCode }],
        },
      };
    case 'release':
      return {
        kind: 'statusLine',
        fields: {
          reasonCode: holdReleasedReasonCode,
          lines: [{ ...taken, toStatus: 'available', toStatusReason: null }],
        },
      };
  }
}

/** The command for what the person entered; undefined when it cannot be sent as it is. */
export function stockChangeAttemptOf(input: {
  stock: ChosenStock;
  change: StockChange;
  businessDate: string;
  ids: ReturnType<typeof useIntentCommandId>;
}): StockChangeAttempt | undefined {
  const { businessDate, change, ids } = input;
  const { line } = input.stock;
  const { kind, fields } =
    line.handlingUnit === null
      ? lineCommandOf(line, change)
      : unitCommandOf(line.handlingUnit.id, change);
  return stockChangeAttemptSchema.safeParse({
    kind,
    action: change.action,
    name: lineTitle(line),
    stockKeyId: line.stockKeyId,
    onHand: line.onHand.value,
    command: {
      ...fields,
      commandId: ids.commandIdFor(JSON.stringify({ kind, fields, businessDate })),
      businessDate,
    },
  }).data;
}

/** The line where the stock of the chosen line now is. */
function newKeyOf(
  lines: readonly { fromStockKeyId: string; toStockKeyId: string }[],
  stockKeyId: string,
): string | null {
  return lines.find((line) => line.fromStockKeyId === stockKeyId)?.toStockKeyId ?? null;
}

/** A status change names no lines in its answer: a line that keeps a part stays the chosen one. */
function keyKeepingAPart(
  attempt: Extract<StockChangeAttempt, { kind: 'statusLine' }>,
): string | null {
  const [taken] = attempt.command.lines;
  const keepsAPart =
    taken !== undefined && compareDecimal(taken.quantity.value, attempt.onHand) < 0;
  return keepsAPart ? attempt.stockKeyId : null;
}

/** Sends the change and names the line to show next, or null when the answer names none. */
export async function postStockChange(
  { commands, unitCommands }: StockChangeApis,
  attempt: StockChangeAttempt,
): Promise<string | null> {
  switch (attempt.kind) {
    case 'moveLine':
      return newKeyOf((await commands.transfer(attempt.command)).lines, attempt.stockKeyId);
    case 'moveUnit':
      return newKeyOf(
        (await unitCommands.transferUnits(attempt.command)).lines,
        attempt.stockKeyId,
      );
    case 'statusUnit':
      return newKeyOf(
        (await unitCommands.changeUnitStatus(attempt.command)).lines,
        attempt.stockKeyId,
      );
    case 'statusLine':
      await commands.changeStatus(attempt.command);
      return keyKeepingAPart(attempt);
  }
}
