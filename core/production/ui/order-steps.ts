import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { takesOwnOutput } from './line-state';
import type { OrderStep } from './order-step-dialog';
import { mayDo } from './production-permission';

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

/** Nothing was posted yet on a draft or a released order. */
export function mayCancel({ status }: ProductionOrder, grants: readonly ActionGrant[]): boolean {
  return (status === 'draft' || status === 'released') && mayDo(grants, 'production.order.cancel');
}

export function mayReverse({ status }: ProductionOrder, grants: readonly ActionGrant[]): boolean {
  return (
    (status === 'in_progress' || status === 'completed') && mayDo(grants, 'production.order.edit')
  );
}

export function mayAcceptDeviation(
  { status }: ProductionOrder,
  grants: readonly ActionGrant[],
): boolean {
  return (
    (status === 'released' || status === 'in_progress') &&
    mayDo(grants, 'production.dispensing.approve')
  );
}

/** Whether a new limit would do anything: nobody dispenses against a finished line or one that packing uses. */
export function takesNewLimit(line: ProductionOrderLine, order: ProductionOrder): boolean {
  return line.finished === null && line.lowerLimit !== null && !takesOwnOutput(line, order);
}
