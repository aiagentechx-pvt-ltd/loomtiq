import { permissionKey } from '@loomtiq/auth';
import {
  productionFloorErrors,
  returnLeftoverCommandSchema,
  returnLeftoverResultSchema,
  type ReturnLeftoverCommand,
  type ReturnLeftoverResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareQuantity, type Quantity } from '@loomtiq/quantity';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import {
  isSameLot,
  judgePosting,
  leftoverOf,
  totalWith,
  type LotOfItem,
  type PostedMovement,
} from '../domain';
import { dispensingSave } from '../domain/permissions';
import { readLine } from '../infra/dispensing-repository';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { baseQuantityFor, LINE_FIELD } from './held-line';
import {
  documentOf,
  holdOrderWithRequest,
  movementsOfOrder,
  ORDER_FIELD,
  REQUEST_DOCUMENT_TYPE,
  statusOf,
} from './held-order';
import { itemText } from './item-lookup';
import { auditedReturn } from './order-audit';
import type { ProductionPorts } from './ports';
import { storedId } from './recipe-content';
import { changedMeanwhile, ProductionRefusal, refuseField, requirePort } from './refusal';
import { stockAtTheLine } from './stock-for-line';

const STOCK_FIELD = 'from.stockKeyId';
const UNIT_FIELD = 'from.handlingUnitId';
const QUANTITY_FIELD = 'quantity';

interface ReturnLeftoverOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type ReturnSession = CommandSession<ReturnLeftoverCommand>;

/** What a return is made for. The order and its request are held, so what was brought and used stays as it is read. */
interface RequestedReturn {
  readonly order: OrderRow;
  readonly line: OrderLineRow;
  /** What the request says, in the base unit of the item. */
  readonly quantity: Quantity;
  /** Read before the return is posted, so the return itself is not taken off yet. */
  readonly movementsBefore: readonly PostedMovement[];
}

async function takeLineOfOrder(
  { tx, input }: ReturnSession,
  { branchId, ports }: ReturnLeftoverOptions,
): Promise<Pick<RequestedReturn, 'order' | 'line'>> {
  const { orderId, orderLineId } = input;
  const { order } = await holdOrderWithRequest(tx, { orderId, branchId, ports }, ORDER_FIELD);
  const judged = judgePosting(statusOf(order), 'return');
  if (judged.kind === 'refused') {
    throw new ProductionRefusal(judged.refusal, ORDER_FIELD, judged.detail);
  }
  const line = await readLine(tx, orderLineId);
  if (line === null || line.orderId !== order.id) {
    throw new ProductionRefusal(productionFloorErrors.lineNotFound, LINE_FIELD, orderLineId);
  }
  return { order, line };
}

/** The movements of the order and those of its material request, which brought its stock. */
async function movementsOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  order: OrderRow,
): Promise<PostedMovement[]> {
  const { materialRequestId } = order;
  const read = requirePort(ports.readDocumentMovements, 'readDocumentMovements');
  const ofOrder = await movementsOfOrder(tx, ports, order);
  const ofRequest =
    materialRequestId === null
      ? []
      : await read(tx, { type: REQUEST_DOCUMENT_TYPE, id: materialRequestId });
  return [...ofOrder, ...ofRequest];
}

/** Refuses more of one lot than is left of what was brought. */
function assertLeft(requested: RequestedReturn, lot: LotOfItem, returned: Quantity): void {
  const left = leftoverOf(requested.movementsBefore, lot, returned.unit);
  if (compareQuantity(returned, left) > 0) {
    throw new ProductionRefusal(
      productionFloorErrors.leftoverTooMuch,
      QUANTITY_FIELD,
      `${returned.value} ${returned.unit} against ${left.value} ${left.unit}`,
    );
  }
}

/** Loose stock: checked, then moved. */
async function returnStock(
  { tx, input, executeNested }: ReturnSession,
  { branchId, ports }: ReturnLeftoverOptions,
  { stockKeyId, requested }: { readonly stockKeyId: string; readonly requested: RequestedReturn },
): Promise<string> {
  const { order, line, quantity } = requested;
  const named = { stockKeyId, field: STOCK_FIELD, order, line };
  const stock = await stockAtTheLine(tx, ports, named);
  assertLeft(requested, stock, quantity);
  const post = requirePort(ports.returnFromProduction, 'returnFromProduction');
  const { commandId, businessDate, device, note, toLocationId } = input;
  const { movementId } = await post({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, 'return_stock'),
      businessDate,
      device,
      note,
      sourceDocument: documentOf(order),
      lines: [{ stockKeyId: stock.id, quantity: input.quantity, toLocationId }],
    },
  });
  return movementId;
}

/** What the unit held must be of the line, as much as the request says, and brought for the order. */
function assertUnitFits(requested: RequestedReturn, { lines }: PostedMovement): void {
  const { line, quantity } = requested;
  const other = lines.find(
    ({ itemId, variantId }) => itemId !== line.itemId || variantId !== line.variantId,
  );
  if (other !== undefined) {
    const detail = `${itemText(other)} for line ${line.lineNumber}, ${itemText(line)}`;
    throw new ProductionRefusal(productionFloorErrors.stockNotOfLine, UNIT_FIELD, detail);
  }
  const nothing = { value: '0', unit: quantity.unit };
  const held = lines.reduce((sum, posted) => totalWith(sum, posted.quantity), nothing);
  if (compareQuantity(held, quantity) !== 0) {
    const detail = `${quantity.value} ${quantity.unit} against ${held.value} ${held.unit}`;
    throw new ProductionRefusal(productionFloorErrors.leftoverUnitDiffers, QUANTITY_FIELD, detail);
  }
  for (const lot of lines) {
    const ofLot = lines.filter((posted) => isSameLot(posted, lot));
    assertLeft(
      requested,
      lot,
      ofLot.reduce((sum, posted) => totalWith(sum, posted.quantity), nothing),
    );
  }
}

/**
 * A whole handling unit: moved, then checked by the lines of the movement, because its content is
 * locked only by the move. A refusal rolls the move back.
 */
async function returnHandlingUnit(
  { tx, input, executeNested }: ReturnSession,
  { branchId, ports }: ReturnLeftoverOptions,
  { handlingUnitId: named, requested }: { handlingUnitId: string; requested: RequestedReturn },
): Promise<string> {
  const { order } = requested;
  const handlingUnitId = storedId(named);
  const lookup = requirePort(ports.lookupHandlingUnits, 'lookupHandlingUnits');
  const unit = (await lookup(tx, [handlingUnitId])).get(handlingUnitId);
  if (unit?.branchId !== branchId || unit.placeId !== order.productionPlaceId) {
    const code = unit?.branchId === branchId ? unit.code : handlingUnitId;
    refuseField(UNIT_FIELD, `Handling unit ${code} is not at the production place of the order.`);
  }
  const post = requirePort(
    ports.returnHandlingUnitsFromProduction,
    'returnHandlingUnitsFromProduction',
  );
  const { commandId, businessDate, device, note, toLocationId } = input;
  const { movementId, lines: moved } = await post({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, 'return_handling_unit'),
      businessDate,
      device,
      note,
      sourceDocument: documentOf(order),
      lines: [{ handlingUnitId, toLocationId }],
    },
  });
  // A stock key names its place, so other keys mean that the unit was moved or filled after the lookup.
  if (moved.some(({ fromStockKeyId }) => !unit.stockKeyIds.includes(fromStockKeyId))) {
    throw changedMeanwhile();
  }
  const posted = (await movementsOf(tx, ports, order)).find(
    (movement) => movement.movementId === movementId,
  );
  if (posted === undefined) {
    throw new Error(`Movement ${movementId} does not name order ${order.id}.`);
  }
  assertUnitFits(requested, posted);
  return movementId;
}

/** Takes what was brought for an order and not used back to the store (ADR-0039 D5). What was dispensed stays as it is. */
export function returnLeftoverCommand(
  options: ReturnLeftoverOptions,
): CommandDefinition<ReturnLeftoverCommand, ReturnLeftoverResult> {
  return {
    module: 'production',
    name: 'return_leftover',
    permission: { kind: 'catalogue', key: permissionKey(dispensingSave) },
    schema: returnLeftoverCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: returnLeftoverResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const { from } = input;
      const { order, line } = await takeLineOfOrder(session, options);
      const requested = {
        order,
        line,
        quantity: baseQuantityFor(input.quantity, line, QUANTITY_FIELD),
        movementsBefore: await movementsOf(tx, options.ports, order),
      };
      const movementId =
        from.kind === 'stock'
          ? await returnStock(session, options, { stockKeyId: from.stockKeyId, requested })
          : await returnHandlingUnit(session, options, {
              handlingUnitId: from.handlingUnitId,
              requested,
            });
      const { commandId } = input;
      return {
        result: {
          commandId,
          orderId: order.id,
          status: statusOf(order),
          movementIds: [movementId],
        },
        auditedRows: [auditedReturn(line, { movementId, quantity: requested.quantity })],
      };
    },
  };
}
