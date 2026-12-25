import { allocationPolicyRefSchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { messageKeySchema } from './message-key';

/** What an order strategy reads of stock. */
export interface OrderedStock {
  stockKeyId: string;
  /** The instant stock first came in; the `first_in` order reads it. */
  firstInAt: Date;
  /** The lot's expiry date, or null; the `first_expired` order reads it. */
  expiryDate: string | null;
}

/** One candidate stock line of an allocation. */
export interface AllocationCandidate extends OrderedStock {
  status: string;
  locationType: string;
  /** Decimal string: on hand minus reserved. */
  unreserved: string;
  /** Stock in a handling unit is issued as a whole unit, never through a reservation. */
  inHandlingUnit: boolean;
  /** The lot's expiry date is before the day the stock is needed. */
  expired: boolean;
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

/** Earliest expiry date first. Stock with no expiry date comes after all dated stock. */
function compareExpiryDates(left: OrderedStock, right: OrderedStock): number {
  if (left.expiryDate === right.expiryDate) {
    return 0;
  }
  if (left.expiryDate === null) {
    return 1;
  }
  if (right.expiryDate === null) {
    return -1;
  }
  return compareText(left.expiryDate, right.expiryDate);
}

/** The order strategies a policy may name. A strategy compares two pieces of stock; 0 means a tie. */
const orderStrategies = {
  first_in: (left: OrderedStock, right: OrderedStock): number =>
    left.firstInAt.getTime() - right.firstInAt.getTime(),
  first_expired: compareExpiryDates,
} as const;

const orderKeys = ['first_in', 'first_expired'] as const;

/** The consistency rules a policy may name. A rule narrows the eligible candidates. */
export const consistencyRules = {
  none: (candidates: readonly AllocationCandidate[]): readonly AllocationCandidate[] => candidates,
} as const;

const consistencyKeys = ['none'] as const;

/** Always the last comparison, so the same input gives the same answer. */
function compareStockKeyIds(left: OrderedStock, right: OrderedStock): number {
  return compareText(left.stockKeyId, right.stockKeyId);
}

const policySchema = z.object({
  id: allocationPolicyRefSchema.shape.id,
  version: allocationPolicyRefSchema.shape.version,
  messageKey: messageKeySchema,
  consistency: z.enum(consistencyKeys),
  order: z.array(z.enum(orderKeys)).min(1, 'Order must list at least one order key.'),
});

export type AllocationPolicy = z.infer<typeof policySchema>;

/** The stock in the order the policy takes it. Allocation and the pick order share it. */
export function orderCandidates<Stock extends OrderedStock>(
  policy: Pick<AllocationPolicy, 'order'>,
  candidates: readonly Stock[],
): Stock[] {
  const strategies = policy.order.map((orderKey) => orderStrategies[orderKey]);
  return [...candidates].sort((left, right) => {
    for (const strategy of strategies) {
      const difference = strategy(left, right);
      if (difference !== 0) {
        return difference;
      }
    }
    return compareStockKeyIds(left, right);
  });
}

/** The pack topic `allocation-policies`: the policies a branch may allocate by, and the default. */
export const allocationPolicyPackSchema = z
  .object({
    defaultPolicyId: allocationPolicyRefSchema.shape.id,
    policies: z.array(policySchema).min(1, 'Policies must list at least one policy.'),
  })
  .superRefine((pack, ctx) => {
    const policyIds = new Set<string>();
    pack.policies.forEach((policy, index) => {
      if (policyIds.has(policy.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['policies', index, 'id'],
          message: `Policy "${policy.id}" is listed more than once.`,
        });
      }
      policyIds.add(policy.id);
    });
    if (!policyIds.has(pack.defaultPolicyId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultPolicyId'],
        message: `Default policy "${pack.defaultPolicyId}" is not listed.`,
      });
    }
  });

export type AllocationPolicyPack = z.infer<typeof allocationPolicyPackSchema>;
