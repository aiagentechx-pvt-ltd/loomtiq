import { permissionKey } from '@loomtiq/auth';
import {
  completeProductionOrderCommandSchema,
  productionOrderErrors,
  productionOrderStatusResultSchema,
  type CompleteProductionOrderCommand,
  type ProductionOrderStatusResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { producedLinesOf, reportedOf, type PostedMovement } from '../domain';
import { orderEdit } from '../domain/permissions';
import { orderOutputsOf, type OrderRow } from '../infra/order-repository';
import { holdOrderWithRequest, movementsOfOrder, ORDER_FIELD } from './held-order';
import { itemText } from './item-lookup';
import { assertMayMove, endOrder } from './order-step';
import { requireLot } from './packed-lines';
import type { HeldRequest, LotOfOutput, ProductionPorts } from './ports';
import { ProductionRefusal, requirePort, retryWhenHoldWasReleased } from './refusal';

interface CompleteOrderOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type CompleteSession = CommandSession<CompleteProductionOrderCommand>;

/** The person decides when all output is reported. Of the main output there must be some. */
async function assertMainOutputReported(
  tx: AppDatabase,
  order: OrderRow,
  movements: readonly PostedMovement[],
): Promise<void> {
  const main = (await orderOutputsOf(tx, order.id)).find(({ role }) => role === 'main');
  if (main === undefined) {
    throw new Error(`Order ${order.id} has no main output.`);
  }
  if (parseDecimal(reportedOf(movements, main, main.expectedUnit).value).isZero()) {
    const { mainOutputNotReported } = productionOrderErrors;
    throw new ProductionRefusal(mainOutputNotReported, ORDER_FIELD, itemText(main));
  }
}

const refuseUnsettled = (detail: string): never => {
  throw new ProductionRefusal(productionOrderErrors.outputNotSettled, ORDER_FIELD, detail);
};

/** Output without a lot is left out: nothing tells its adjusted stock from the stock of another order. */
async function lotsMadeBy(
  tx: AppDatabase,
  ports: ProductionPorts,
  movements: readonly PostedMovement[],
): Promise<LotOfOutput[]> {
  const made = producedLinesOf(movements).flatMap(({ itemId, variantId, lotId }) =>
    lotId === null ? [] : [{ itemId, variantId, lotId }],
  );
  if (made.length === 0) {
    return [];
  }
  const lotIds = [...new Set(made.map(({ lotId }) => lotId))];
  const lots = await requirePort(ports.describeLots, 'describeLots')(tx, lotIds);
  return made.map(({ itemId, variantId, lotId }) => ({
    itemId,
    variantId,
    lotCode: requireLot(lots, lotId).code,
  }));
}

/**
 * Refuses while output of the order waits for an inspection, or for a new report after quality asked
 * to adjust it. The lots are asked for too, because an adjusted lot has no open inspection.
 */
async function assertSettled(
  tx: AppDatabase,
  { branchId, ports }: CompleteOrderOptions,
  { order, movements }: { order: OrderRow; movements: readonly PostedMovement[] },
): Promise<void> {
  const readOpen = requirePort(ports.openInspectionsOfOrder, 'openInspectionsOfOrder');
  const [openRequest] = await readOpen(tx, order.id);
  if (openRequest !== undefined) {
    refuseUnsettled(openRequest);
  }
  const lots = await lotsMadeBy(tx, ports, movements);
  if (lots.length === 0) {
    return;
  }
  const readAwaiting = requirePort(ports.stockAwaitingInspection, 'stockAwaitingInspection');
  const [awaiting] = await readAwaiting(tx, { branchId, lots });
  if (awaiting !== undefined) {
    refuseUnsettled(`lot ${awaiting.lotCode}, ${awaiting.onHand.value} ${awaiting.onHand.unit}`);
  }
}

/** Frees the stock that the order did not need. A request that was issued in full is closed already. */
async function closeRequest(
  { input, executeNested }: CompleteSession,
  { branchId, ports }: CompleteOrderOptions,
  request: HeldRequest | null,
): Promise<void> {
  if (!request?.isOpen) {
    return;
  }
  const { materialRequestId, version } = request;
  const commandId = deriveCommandId(input.commandId, 'close_material_request');
  const close = requirePort(ports.closeMaterialRequest, 'closeMaterialRequest');
  await close({
    executeNested,
    branchId,
    command: { commandId, materialRequestId, version },
  }).catch(retryWhenHoldWasReleased);
}

/** Ends the production of an order (ADR-0039 D4). Its yield is shown and refuses nothing; it is stored when the order is closed. */
export function completeOrderCommand(
  options: CompleteOrderOptions,
): CommandDefinition<CompleteProductionOrderCommand, ProductionOrderStatusResult> {
  return {
    module: 'production',
    name: 'complete_production_order',
    permission: { kind: 'catalogue', key: permissionKey(orderEdit) },
    schema: completeProductionOrderCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: productionOrderStatusResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const { commandId, orderId, expectedVersion } = input;
      const { order, request } = await holdOrderWithRequest(
        tx,
        { ...options, orderId },
        ORDER_FIELD,
      );
      const toStatus = 'completed';
      assertMayMove(order, toStatus, expectedVersion);
      const movements = await movementsOfOrder(tx, options.ports, order);
      await assertMainOutputReported(tx, order, movements);
      await assertSettled(tx, options, { order, movements });
      await closeRequest(session, options, request);
      const auditedRow = await endOrder(session, order, { toStatus });
      return {
        result: { commandId, orderId: order.id, status: toStatus, version: order.version + 1 },
        auditedRows: [auditedRow],
      };
    },
  };
}
