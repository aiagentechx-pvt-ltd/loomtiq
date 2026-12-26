import { permissionKey } from '@loomtiq/auth';
import {
  closeProductionOrderCommandSchema,
  productionOrderStatusResultSchema,
  type CloseProductionOrderCommand,
  type ProductionOrderStatusResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { orderApprove } from '../domain/permissions';
import { orderOutputsOf } from '../infra/order-repository';
import { holdOrder, movementsOfOrder, ORDER_FIELD } from './held-order';
import { itemText } from './item-lookup';
import { figuresOf, mainOutputOf } from './order-figures';
import { assertMayMove, endOrder } from './order-step';
import type { PostedOrder } from './packing-use';
import type { ProductionPorts } from './ports';
import { refuseField } from './refusal';

interface CloseOrderOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** A correction after the completion can take back all the main output. The order would then be closed on a yield of zero. */
function assertMainOutputLeft(posted: PostedOrder): void {
  const { main, isReported } = mainOutputOf(posted);
  if (!isReported) {
    refuseField(
      ORDER_FIELD,
      `This order has no output left: all that was reported of its main output (${itemText(main)}) was reversed.`,
    );
  }
}

/** Ends the review of an order and stores its figures for good. Nothing is posted against it after that (ADR-0039 D4). */
export function closeOrderCommand(
  options: CloseOrderOptions,
): CommandDefinition<CloseProductionOrderCommand, ProductionOrderStatusResult> {
  return {
    module: 'production',
    name: 'close_production_order',
    permission: { kind: 'catalogue', key: permissionKey(orderApprove) },
    schema: closeProductionOrderCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: productionOrderStatusResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const { commandId, orderId, expectedVersion } = input;
      const { branchId, ports } = options;
      const order = await holdOrder(tx, { orderId, branchId }, ORDER_FIELD);
      const toStatus = 'closed';
      assertMayMove(order, toStatus, expectedVersion);
      const posted = {
        order,
        outputs: await orderOutputsOf(tx, order.id),
        movements: await movementsOfOrder(tx, ports, order),
      };
      assertMainOutputLeft(posted);
      const finalFigures = await figuresOf(tx, ports, posted);
      const auditedRow = await endOrder(session, order, { toStatus, finalFigures });
      return {
        result: { commandId, orderId: order.id, status: toStatus, version: order.version + 1 },
        auditedRows: [auditedRow],
      };
    },
  };
}
