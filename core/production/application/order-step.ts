import type { productionOrderStatuses } from '@loomtiq/contracts';
import type { AuditedRow, CommandSession } from '@loomtiq/write';
import { judgeMove, type FinalFigures } from '../domain';
import { moveOrder, type OrderRow } from '../infra/order-repository';
import { auditedUpdate } from './audited-row';
import { assertAsRead, ORDER_FIELD, statusOf } from './held-order';
import { ProductionRefusal } from './refusal';

/** Refuses a step that the status does not allow, and then one on an order that changed since it was read. */
export function assertMayMove(
  order: OrderRow,
  toStatus: (typeof productionOrderStatuses)[number],
  expectedVersion: number,
): void {
  const move = judgeMove(statusOf(order), toStatus);
  if (move.kind === 'refused') {
    throw new ProductionRefusal(move.refusal, ORDER_FIELD, move.detail);
  }
  assertAsRead(order, expectedVersion);
}

type EndOfOrder =
  | { readonly toStatus: 'completed' }
  | { readonly toStatus: 'closed'; readonly finalFigures: FinalFigures };

/** Moves an order towards its end, and gives the audit row of it. The event is named after the status. */
export async function endOrder(
  { tx, actor, stamp }: Pick<CommandSession<unknown>, 'tx' | 'actor' | 'stamp'>,
  order: OrderRow,
  end: EndOfOrder,
): Promise<AuditedRow> {
  const { toStatus } = end;
  await moveOrder(tx, order, { ...end, reason: toStatus, createdByName: actor.label, stamp });
  return auditedUpdate(
    { entity: 'production_order', entityId: order.id, branchId: order.branchId },
    { status: order.status },
    { status: toStatus },
  );
}
