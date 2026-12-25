import { permissionKey } from '@loomtiq/auth';
import {
  cancelProductionOrderCommandSchema,
  productionOrderErrors,
  productionOrderStatusResultSchema,
  type CancelProductionOrderCommand,
  type ProductionOrderStatusResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { judgeMove } from '../domain';
import { orderCancel } from '../domain/permissions';
import { moveOrder, startReasonOf, type OrderRow } from '../infra/order-repository';
import { auditedUpdate } from './audited-row';
import { assertAsRead, holdOrderWithRequest, ORDER_FIELD, statusOf } from './held-order';
import type { HeldRequest, ProductionPorts } from './ports';
import { ProductionRefusal, requirePort, retryWhenHoldWasReleased } from './refusal';

interface CancelOrderOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type CancelSession = CommandSession<CancelProductionOrderCommand>;

/** An order can be cancelled until something is issued, dispensed or reported (ADR-0039 D4). */
async function assertNotStarted(
  tx: AppDatabase,
  order: OrderRow,
  request: HeldRequest | null,
): Promise<void> {
  const move = judgeMove(statusOf(order), 'cancelled');
  if (move.kind === 'refused') {
    const startedBy = await startReasonOf(tx, order.id);
    const detail = startedBy === null ? move.detail : `${move.detail}, ${startedBy}`;
    throw new ProductionRefusal(move.refusal, ORDER_FIELD, detail);
  }
  if (request?.hasIssues) {
    throw new ProductionRefusal(productionOrderErrors.alreadyStarted, ORDER_FIELD, request.number);
  }
}

/** Frees the stock of the order. A request that is no longer open holds none. */
async function cancelRequest(
  { input, executeNested }: CancelSession,
  { branchId, ports }: CancelOrderOptions,
  request: HeldRequest | null,
): Promise<void> {
  if (!request?.isOpen) {
    return;
  }
  const cancel = requirePort(ports.cancelMaterialRequest, 'cancelMaterialRequest');
  await cancel({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(input.commandId, 'cancel_material_request'),
      materialRequestId: request.materialRequestId,
      expectedVersion: request.version,
      reasonCode: input.reasonCode,
    },
  }).catch(retryWhenHoldWasReleased);
}

/** Withdraws an order that has not started, and its material request with the stock held for it. */
export function cancelOrderCommand(
  options: CancelOrderOptions,
): CommandDefinition<CancelProductionOrderCommand, ProductionOrderStatusResult> {
  return {
    module: 'production',
    name: 'cancel_production_order',
    permission: { kind: 'catalogue', key: permissionKey(orderCancel) },
    schema: cancelProductionOrderCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: productionOrderStatusResultSchema,
    handle: async (session) => {
      const { tx, input, actor, stamp } = session;
      const { commandId, orderId, expectedVersion, reasonCode } = input;
      const { order, request } = await holdOrderWithRequest(
        tx,
        { ...options, orderId },
        ORDER_FIELD,
      );
      await assertNotStarted(tx, order, request);
      assertAsRead(order, expectedVersion);
      await cancelRequest(session, options, request);
      const status = 'cancelled';
      await moveOrder(tx, order, {
        toStatus: status,
        reason: 'cancelled',
        reasonCode,
        createdByName: actor.label,
        stamp,
      });
      return {
        result: { commandId, orderId: order.id, status, version: order.version + 1 },
        auditedRows: [
          auditedUpdate(
            { entity: 'production_order', entityId: order.id, branchId: order.branchId },
            { status: order.status },
            { status, cancel_reason: reasonCode },
          ),
        ],
      };
    },
  };
}
