import { permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import { productionOrderErrors, type productionOrderStatuses } from '@loomtiq/contracts';
import { orderApprove, orderCancel, orderEdit } from './permissions';

type OrderStatus = (typeof productionOrderStatuses)[number];

/** What posts stock against an order. `return`: leftovers back to the store. `correction`: one posting reversed. */
type OrderPosting = 'issue' | 'dispensing' | 'output' | 'return' | 'correction';

type Refusal = (typeof productionOrderErrors)[keyof typeof productionOrderErrors];

interface Refused {
  readonly kind: 'refused';
  readonly refusal: Refusal;
  /** The status and what was tried. */
  readonly detail: string;
}

/**
 * The moves a person makes, each with the permission it needs (ADR-0039 D4). `released` to
 * `in_progress` is not here, because no person makes it: a posting does.
 */
const movesByPerson: Record<OrderStatus, Partial<Record<OrderStatus, PermissionDefinition>>> = {
  draft: { released: orderApprove, cancelled: orderCancel },
  released: { cancelled: orderCancel },
  in_progress: { completed: orderEdit },
  completed: { closed: orderApprove },
  closed: {},
  cancelled: {},
};

const postingsByStatus: Record<OrderStatus, readonly OrderPosting[]> = {
  draft: [],
  released: ['issue', 'dispensing', 'output'],
  in_progress: ['issue', 'dispensing', 'output', 'return', 'correction'],
  completed: ['return', 'correction'],
  closed: [],
  cancelled: [],
};

/** Whether a person may move an order there, and with which permission. */
export function judgeMove(
  from: OrderStatus,
  to: OrderStatus,
): { kind: 'allowed'; permission: string } | Refused {
  const permission = movesByPerson[from][to];
  if (permission === undefined) {
    const refusal =
      to === 'cancelled' && from === 'in_progress'
        ? productionOrderErrors.alreadyStarted
        : productionOrderErrors.stepNotAllowed;
    return { kind: 'refused', refusal, detail: `${from} to ${to}` };
  }
  return { kind: 'allowed', permission: permissionKey(permission) };
}

/** Whether an order takes this posting, and the status it has afterwards: the first one starts the order. */
export function judgePosting(
  status: OrderStatus,
  posting: OrderPosting,
): { kind: 'allowed'; statusAfter: OrderStatus } | Refused {
  if (!postingsByStatus[status].includes(posting)) {
    return {
      kind: 'refused',
      refusal: productionOrderErrors.stepNotAllowed,
      detail: `${posting} on ${status}`,
    };
  }
  return { kind: 'allowed', statusAfter: status === 'released' ? 'in_progress' : status };
}
