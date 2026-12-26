import type { AuditedRow, CommandSession } from '@loomtiq/write';
import type { judgePosting } from '../domain';
import { moveOrder, type OrderRow } from '../infra/order-repository';
import { auditedUpdate } from './audited-row';

type AllowedPosting = Extract<ReturnType<typeof judgePosting>, { kind: 'allowed' }>;

/**
 * Moves an order that this posting starts, and gives the audit row of it. An order that has started
 * already stays as it is. `order` is the row as it is held, before any change.
 */
export async function startOrder(
  { tx, actor, stamp }: Pick<CommandSession<unknown>, 'tx' | 'actor' | 'stamp'>,
  order: OrderRow,
  first: {
    readonly statusAfter: AllowedPosting['statusAfter'];
    readonly reason: 'first_dispensing' | 'first_output';
    readonly movementId: string;
  },
): Promise<AuditedRow[]> {
  const { statusAfter: toStatus, reason, movementId } = first;
  if (toStatus === order.status) {
    return [];
  }
  await moveOrder(tx, order, { toStatus, reason, movementId, createdByName: actor.label, stamp });
  return [
    auditedUpdate(
      { entity: 'production_order', entityId: order.id, branchId: order.branchId },
      { status: order.status },
      { status: toStatus },
    ),
  ];
}
