import { permissionKey } from '@loomtiq/auth';
import {
  addExtraLineCommandSchema,
  orderLineResultSchema,
  productionFloorErrors,
  productionOrderErrors,
  type AddExtraLineCommand,
  type OrderLineResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import type { CommandDefinition, CommandSession } from '@loomtiq/write';
import { isSameItem, type ItemRef } from '../domain';
import { convertsTo, exactIn, isTooLargeToKeep, roundHalfUp } from '../domain/exact-conversion';
import { dispensingSave } from '../domain/permissions';
import { insertExtraLine, orderLinesOf, type OrderRow } from '../infra/order-repository';
import { takesBulk } from './bulk-line';
import { holdOrder, ORDER_FIELD } from './held-order';
import { requireTakesDispensing } from './held-line';
import { requireUsableItems } from './item-lookup';
import { auditedLines } from './order-audit';
import type { ItemRecord, ProductionPorts } from './ports';
import { storedRef } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort } from './refusal';

/**
 * No recipe asks for an extra line, so any less than its quantity is fine. More needs an accepted
 * deviation, as on every other line.
 */
const EXTRA_LINE_LIMITS = { underPercent: '100', overPercent: '0' } as const;

const ITEM_FIELD = 'itemId';

interface AddExtraLineOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type ExtraLineSession = CommandSession<AddExtraLineCommand>;

function assertKnownReason(reasonCode: string, ports: ProductionPorts): void {
  const reasons = requirePort(ports.extraReasons, 'extraReasons')();
  if (!reasons.some(({ code }) => code === reasonCode)) {
    throw new ProductionRefusal(productionFloorErrors.extraReasonUnknown, 'reasonCode', reasonCode);
  }
}

/** What was typed, rounded once to the decimals of the item. */
function roundedFor({ value, unit }: Quantity, { baseUnit, baseDecimals }: ItemRecord): string {
  if (!convertsTo(unit, baseUnit)) {
    refuseField('quantity.unit', `${unit} does not convert to ${baseUnit}, the unit of the item.`);
  }
  const rounded = roundHalfUp(
    exactIn({ value: parseDecimal(value), unit }, baseUnit),
    baseDecimals,
  );
  const inBaseUnit = parseDecimal(rounded);
  if (inBaseUnit.isZero()) {
    refuseField('quantity.value', `${value} ${unit} comes to nothing in ${baseUnit}.`);
  }
  if (isTooLargeToKeep(inBaseUnit)) {
    refuseField('quantity.value', `${value} ${unit} is too large to keep in ${baseUnit}.`);
  }
  return rounded;
}

async function usableItem(
  { tx, input }: ExtraLineSession,
  ports: ProductionPorts,
): Promise<ItemRecord> {
  const ref = storedRef(input);
  const items = await requireUsableItems(tx, ports, {
    refs: [{ ...ref, field: ITEM_FIELD }],
    refusal: productionOrderErrors.itemInactive,
  });
  const item = items.get(ref.itemId);
  if (item === undefined) {
    throw new Error(`Item ${ref.itemId} was found usable, but its record is missing.`);
  }
  return item;
}

/**
 * A second line for an item of the recipe would get around the upper limit that its own line has.
 * The line for the bulk of a packed item does not count: nothing is dispensed against it.
 */
async function assertNotOnRecipe(tx: AppDatabase, order: OrderRow, added: ItemRef): Promise<void> {
  const recipeLines = (await orderLinesOf(tx, order.id)).filter(
    (line) => !line.isExtra && !takesBulk(line, order) && isSameItem(line, added),
  );
  const openLine = recipeLines.find(({ finishedAt }) => finishedAt === null);
  if (openLine !== undefined) {
    refuseField(
      ITEM_FIELD,
      `Line ${openLine.lineNumber} of the recipe is for this item already. Dispense against that line. More than its upper limit needs an accepted deviation.`,
    );
  }
  const [finishedLine] = recipeLines;
  if (finishedLine !== undefined) {
    refuseField(
      ITEM_FIELD,
      `Line ${finishedLine.lineNumber} of the recipe is for this item already. It is finished and takes nothing more.`,
    );
  }
}

/** Adds a line beyond the recipe, such as an adjustment after a failed test (ADR-0039 D5). Posts nothing and raises no request. */
export function addExtraLineCommand({
  branchId,
  ports,
}: AddExtraLineOptions): CommandDefinition<AddExtraLineCommand, OrderLineResult> {
  return {
    module: 'production',
    name: 'add_extra_line',
    permission: { kind: 'catalogue', key: permissionKey(dispensingSave) },
    schema: addExtraLineCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: orderLineResultSchema,
    handle: async (session) => {
      const { tx, input, stamp } = session;
      const { commandId, orderId, quantity, reasonCode } = input;
      const order = await holdOrder(tx, { orderId, branchId }, ORDER_FIELD);
      requireTakesDispensing(order, ORDER_FIELD);
      assertKnownReason(reasonCode, ports);
      const item = await usableItem(session, ports);
      const ref = storedRef(input);
      await assertNotOnRecipe(tx, order, ref);
      const line = await insertExtraLine(tx, order, {
        ...ref,
        ...EXTRA_LINE_LIMITS,
        extraReasonCode: reasonCode,
        exactValue: quantity.value,
        exactUnit: quantity.unit,
        roundedValue: roundedFor(quantity, item),
        baseUnit: item.baseUnit,
        stamp,
      });
      return {
        result: { commandId, orderId: order.id, orderLineId: line.id },
        auditedRows: auditedLines([line]),
      };
    },
  };
}
