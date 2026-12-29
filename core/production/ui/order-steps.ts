import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { takesOwnOutput } from './line-state';
import type { OrderStep } from './order-step-dialog';
import { mayDo } from './production-permission';

// Mirrors `domain/order-status.ts`, so a person is offered only what the server takes. Change both together.

type OrderStatus = ProductionOrder['status'];

/** The next step of an order and the permission it needs, as the server judges it (ADR-0039 D4). */
const nextSteps: Partial<Record<OrderStatus, { step: OrderStep; permission: string }>> = {
  draft: { step: 'release', permission: 'production.order.approve' },
  in_progress: { step: 'complete', permission: 'production.order.edit' },
  completed: { step: 'close', permission: 'production.order.approve' },
};

/** The step this person may take with the order now, or null. */
export function nextStepOf(
  { status }: ProductionOrder,
  grants: readonly ActionGrant[],
): OrderStep | null {
  const next = nextSteps[status];
  return next !== undefined && mayDo(grants, next.permission) ? next.step : null;
}

/** Before anything was posted. Cancelling a released order also cancels its material request. */
export function mayCancel(
  { status, materialRequest }: ProductionOrder,
  grants: readonly ActionGrant[],
): boolean {
  if (!mayDo(grants, 'production.order.cancel')) {
    return false;
  }
  const hasRequest = materialRequest !== null;
  return (
    status === 'draft' ||
    (status === 'released' && (!hasRequest || mayDo(grants, 'inventory.material-request.cancel')))
  );
}

/** Inventory posts the reversal under the person's own permission. */
export function mayReverse({ status }: ProductionOrder, grants: readonly ActionGrant[]): boolean {
  return (
    (status === 'in_progress' || status === 'completed') &&
    mayDo(grants, 'production.order.edit') &&
    mayDo(grants, 'inventory.reversal.save')
  );
}

const takesDispensing = ({ status }: ProductionOrder): boolean =>
  status === 'released' || status === 'in_progress';

export function mayAcceptDeviation(
  order: ProductionOrder,
  grants: readonly ActionGrant[],
): boolean {
  return takesDispensing(order) && mayDo(grants, 'production.dispensing.approve');
}

/** The order completes only when every line is finished, also one without limits or one that packing uses. */
export function mayFinishLine(order: ProductionOrder, grants: readonly ActionGrant[]): boolean {
  return takesDispensing(order) && mayDo(grants, 'production.dispensing.save');
}

/**
 * Whether a new limit would do anything. Nobody dispenses against a finished line or one that packing
 * uses, and a linked line has no limits.
 */
export function takesNewLimit(line: ProductionOrderLine, order: ProductionOrder): boolean {
  return line.finished === null && line.lowerLimit !== null && !takesOwnOutput(line, order);
}
