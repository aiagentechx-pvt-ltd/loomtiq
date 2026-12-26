import { permissionKey } from '@loomtiq/auth';
import {
  dispenseCommandSchema,
  dispenseResultSchema,
  productionFloorErrors,
  shelfLifeErrors,
  type DispenseCommand,
  type DispenseResult,
} from '@loomtiq/contracts';
import type { Quantity } from '@loomtiq/quantity';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { judgeDispensing, totalWith } from '../domain';
import { dispensingSave } from '../domain/permissions';
import { insertDispensing } from '../infra/dispensing-repository';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { holdOrderWithRequest, ORDER_DOCUMENT_TYPE } from './held-order';
import { baseQuantityFor, LINE_FIELD, openLineOf, requireOrderIdOfLine } from './held-line';
import { itemText } from './item-lookup';
import { judgedLineOf } from './judged-line';
import { auditedDispensing } from './order-audit';
import type { ProductionPorts, StockRecord } from './ports';
import { storedId } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort, type ProductionError } from './refusal';
import { startOrder } from './start-order';

const STOCK_FIELD = 'stockKeyId';
const QUANTITY_FIELD = 'quantity';

interface DispenseOptions {
  readonly branchId: string;
  /** Today at the branch. */
  readonly today: string;
  readonly ports: ProductionPorts;
}

type DispenseSession = CommandSession<DispenseCommand>;

/** The order and its line, both held, when they still take a dispensing. The request is held too, because stock is posted. */
async function takeLineToDispense(
  { tx, input }: DispenseSession,
  { branchId, ports }: DispenseOptions,
) {
  const orderId = await requireOrderIdOfLine(tx, { orderLineId: input.orderLineId, branchId });
  const { order } = await holdOrderWithRequest(tx, { orderId, branchId, ports }, LINE_FIELD);
  return { order, ...(await openLineOf(tx, order, input.orderLineId)) };
}

/** The stock named, when it is what the line asks for and lies where the order is made. */
async function stockForLine(
  { tx, input }: DispenseSession,
  { branchId, ports }: DispenseOptions,
  { order, line }: { order: OrderRow; line: OrderLineRow },
): Promise<StockRecord> {
  const stockKeyId = storedId(input.stockKeyId);
  const found = await requirePort(ports.lookupStock, 'lookupStock')(tx, [stockKeyId]);
  const stock = found.get(stockKeyId);
  if (stock === undefined || stock.branchId !== branchId) {
    refuseField(STOCK_FIELD, `This branch has nothing left of stock ${stockKeyId}.`);
  }
  if (stock.itemId !== line.itemId || stock.variantId !== line.variantId) {
    const { stockNotOfLine } = productionFloorErrors;
    const detail = `${itemText(stock)} for line ${line.lineNumber}, ${itemText(line)}`;
    throw new ProductionRefusal(stockNotOfLine, STOCK_FIELD, detail);
  }
  if (stock.placeId !== order.productionPlaceId) {
    refuseField(STOCK_FIELD, 'This stock is not at the production place of the order.');
  }
  return stock;
}

function fieldOf(refusal: ProductionError): string {
  const { stockHeld, aboveUpperLimit } = productionFloorErrors;
  if (refusal === stockHeld || refusal === shelfLifeErrors.stockExpired) {
    return STOCK_FIELD;
  }
  return refusal === aboveUpperLimit ? QUANTITY_FIELD : LINE_FIELD;
}

/** Judged on the total of the line before anything is posted. Gives that total. */
async function judgeTotal(
  { tx, stamp }: DispenseSession,
  { today, ports }: DispenseOptions,
  taken: { line: OrderLineRow; stock: StockRecord; quantity: Quantity },
): Promise<Quantity> {
  const { stock, quantity } = taken;
  const line = await judgedLineOf(tx, taken.line, ports);
  const refused = judgeDispensing({ line, stock, quantity, dispensedById: stamp.actorId, today });
  if (refused !== null) {
    throw new ProductionRefusal(refused.refusal, fieldOf(refused.refusal), refused.detail);
  }
  return totalWith(line.dispensed, quantity);
}

/** One movement of inventory that consumes the stock where it is, under the caller's own rights. */
async function consume(
  { input, executeNested }: DispenseSession,
  { branchId, ports }: DispenseOptions,
  { order: { id, number }, stockKeyId }: { order: OrderRow; stockKeyId: string },
): Promise<string> {
  if (number === null) {
    throw new Error(`Order ${id} was released without a number.`);
  }
  const report = requirePort(ports.reportProduction, 'reportProduction');
  const { commandId, businessDate, device, note, quantity } = input;
  const { movementId } = await report({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, 'consume_dispensed'),
      businessDate,
      device,
      note,
      sourceDocument: { type: ORDER_DOCUMENT_TYPE, id, code: number },
      consumed: [{ stockKeyId, quantity }],
      produced: [],
    },
  });
  return movementId;
}

/** Takes a weighed or counted quantity from stock at the production place for one line (ADR-0039 D5). */
export function dispenseCommand(
  options: DispenseOptions,
): CommandDefinition<DispenseCommand, DispenseResult> {
  return {
    module: 'production',
    name: 'dispense',
    permission: { kind: 'catalogue', key: permissionKey(dispensingSave) },
    schema: dispenseCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: dispenseResultSchema,
    handle: async (session) => {
      const { tx, input, actor, stamp } = session;
      const { order, line, statusAfter } = await takeLineToDispense(session, options);
      const stock = await stockForLine(session, options, { order, line });
      const quantity = baseQuantityFor(input.quantity, line, QUANTITY_FIELD);
      const dispensed = await judgeTotal(session, options, { line, stock, quantity });
      const movementId = await consume(session, options, { order, stockKeyId: stock.id });
      const row = await insertDispensing(tx, line, {
        stockKeyId: stock.id,
        lotId: stock.lotId,
        quantityValue: quantity.value,
        quantityUnit: quantity.unit,
        movementId,
        createdByName: actor.label,
        stamp,
      });
      const start = { statusAfter, reason: 'first_dispensing', movementId } as const;
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          orderLineId: line.id,
          status: statusAfter,
          movementIds: [movementId],
          dispensed,
        },
        auditedRows: [auditedDispensing(row), ...(await startOrder(session, order, start))],
      };
    },
  };
}
