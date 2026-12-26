import { permissionKey } from '@loomtiq/auth';
import {
  closeProductionOrderCommandSchema,
  productionOrderStatusResultSchema,
  type CloseProductionOrderCommand,
  type ProductionOrderStatusResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { reportedOf, yieldOf, type FinalFigures } from '../domain';
import { orderApprove } from '../domain/permissions';
import { orderOutputsOf, type OrderRow } from '../infra/order-repository';
import { holdOrder, movementsOfOrder, ORDER_FIELD } from './held-order';
import { assertMayMove, endOrder } from './order-step';
import { packingUseFromMovements } from './packing-use';
import { plainFigure } from './plain-figure';
import type { ProductionPorts } from './ports';

interface CloseOrderOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** Yield for each output and the loss for each lot that was packed, over all that was posted for the order and still counts. */
async function finalFiguresOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  order: OrderRow,
): Promise<FinalFigures> {
  const outputs = await orderOutputsOf(tx, order.id);
  const movements = await movementsOfOrder(tx, ports, order);
  return {
    outputs: outputs.map((output) => {
      const { outputNumber, expectedValue, expectedUnit } = output;
      const expected = { value: plainFigure(expectedValue), unit: expectedUnit };
      const reported = reportedOf(movements, output, expectedUnit);
      return { outputNumber, expected, reported, yield: yieldOf(reported, expected) };
    }),
    packingUse: await packingUseFromMovements(tx, ports, { order, outputs, movements }),
  };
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
      const finalFigures = await finalFiguresOf(tx, ports, order);
      const auditedRow = await endOrder(session, order, { toStatus, finalFigures });
      return {
        result: { commandId, orderId: order.id, status: toStatus, version: order.version + 1 },
        auditedRows: [auditedRow],
      };
    },
  };
}
