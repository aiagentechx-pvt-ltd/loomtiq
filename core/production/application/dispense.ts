import { permissionKey } from '@loomtiq/auth';
import {
  dispenseCommandSchema,
  dispenseResultSchema,
  type DispenseCommand,
  type DispenseResult,
} from '@loomtiq/contracts';
import type { Quantity } from '@loomtiq/quantity';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { judgeDispensing, totalWith } from '../domain';
import { dispensingSave } from '../domain/permissions';
import { insertDispensings } from '../infra/dispensing-repository';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { takesBulk } from './bulk-line';
import { documentOf, holdOrder, holdOrderWithRequest } from './held-order';
import {
  baseQuantityFor,
  LINE_FIELD,
  QUANTITY_FIELD,
  STOCK_FIELD,
  openLineOf,
  requireOrderIdOfLine,
} from './held-line';
import { issueForDispensing, type StockToIssue } from './issue-for-dispensing';
import { judgedLineOf, refusedFieldOf } from './judged-line';
import { auditedDispensing } from './order-audit';
import type { ProductionPorts, StockRecord } from './ports';
import { ProductionRefusal, refuseField, requirePort, showRefusalAt } from './refusal';
import { stockForLine } from './stock-for-line';
import { startOrder } from './start-order';

interface DispenseOptions {
  readonly branchId: string;
  /** Today at the branch. */
  readonly today: string;
  readonly ports: ProductionPorts;
}

type DispenseSession = CommandSession<DispenseCommand>;

/** How inventory's commands name the stock they take. */
const INVENTORY_STOCK_FIELD = /^(lines|consumed)\b/;

/**
 * The field of this request for one that inventory refused. A dispensing names one stock and one
 * quantity, so the line numbers of inventory say nothing to the person. Other fields keep their name.
 */
function requestField(field: string): string {
  if (!INVENTORY_STOCK_FIELD.test(field)) {
    return field;
  }
  return /\.quantity\b/.test(field) ? QUANTITY_FIELD : STOCK_FIELD;
}

/** The order and its line, both held, when they still take a dispensing. The request is held too, because stock is posted. */
async function takeLineToDispense(
  { tx, input }: DispenseSession,
  { branchId, ports }: DispenseOptions,
) {
  const orderId = await requireOrderIdOfLine(tx, { orderLineId: input.orderLineId, branchId });
  const named = { orderId, branchId, ports };
  const { order, request } = await holdOrderWithRequest(tx, named, LINE_FIELD);
  const opened = await openLineOf(tx, order, input.orderLineId);
  if (takesBulk(opened.line, order)) {
    // Dispensed here, the bulk would be gone with no pieces for it, and packing would not count it.
    refuseField(
      LINE_FIELD,
      `Line ${opened.line.lineNumber} is for the bulk of this order. Report the packed pieces instead: that uses up the bulk.`,
    );
  }
  return { order, request, ...opened };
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
    throw new ProductionRefusal(refused.refusal, refusedFieldOf(refused.refusal), refused.detail);
  }
  return totalWith(line.dispensed, quantity);
}

/** One movement of inventory that consumes the stock where it is, under the caller's own rights. */
async function consume(
  { input, executeNested }: DispenseSession,
  { branchId, ports }: DispenseOptions,
  { order, stockKeyId }: { order: OrderRow; stockKeyId: string },
): Promise<string> {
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
      sourceDocument: documentOf(order),
      consumed: [{ stockKeyId, quantity }],
      produced: [],
    },
  });
  return movementId;
}

/**
 * Brings the stock to the line when it is still in the store, and consumes it there. Gives the stock
 * key it was consumed from, every movement in order, and the order as it is afterwards: an issue
 * against its request has started it.
 */
async function issueAndConsume(
  session: DispenseSession,
  options: DispenseOptions,
  taken: StockToIssue,
) {
  const { order, stock } = taken;
  if (stock.placeId === order.productionPlaceId) {
    const consumedBy = await consume(session, options, { order, stockKeyId: stock.id });
    return { order, stockKeyId: stock.id, movementIds: [consumedBy], consumedBy };
  }
  const { stockKeyId, movementIds } = await issueForDispensing(session, options, taken);
  const consumedBy = await consume(session, options, { order, stockKeyId });
  const named = { orderId: order.id, branchId: order.branchId };
  return {
    order: await holdOrder(session.tx, named, LINE_FIELD),
    stockKeyId,
    movementIds: [...movementIds, consumedBy],
    consumedBy,
  };
}

/** Takes a weighed or counted quantity of stock for one line, also what is still in the store (ADR-0039 D5). */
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
      const { order, request, line, statusAfter } = await takeLineToDispense(session, options);
      const named = { stockKeyId: input.stockKeyId, field: STOCK_FIELD, order, line };
      const stock = await stockForLine(tx, options.ports, named);
      const quantity = baseQuantityFor(input.quantity, line, QUANTITY_FIELD);
      const dispensed = await judgeTotal(session, options, { line, stock, quantity });
      const taken = { order, request, line, stock, quantity };
      const posted = await issueAndConsume(session, options, taken).catch((error: unknown) =>
        showRefusalAt(error, requestField),
      );
      const rows = await insertDispensings(tx, stamp, [
        {
          line,
          stockKeyId: posted.stockKeyId,
          lotId: stock.lotId,
          quantityValue: quantity.value,
          quantityUnit: quantity.unit,
          movementId: posted.consumedBy,
          createdByName: actor.label,
        },
      ]);
      const start = {
        statusAfter,
        reason: 'first_dispensing',
        movementId: posted.consumedBy,
      } as const;
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          orderLineId: line.id,
          status: statusAfter,
          movementIds: posted.movementIds,
          dispensed,
        },
        auditedRows: [
          ...rows.map(auditedDispensing),
          ...(await startOrder(session, posted.order, start)),
        ],
      };
    },
  };
}
