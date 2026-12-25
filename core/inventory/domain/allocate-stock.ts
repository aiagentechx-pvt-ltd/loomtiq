import type { allocationSkipReasons } from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import {
  compareStockKeyIds,
  consistencyRules,
  orderStrategies,
  type AllocationCandidate,
  type AllocationPolicy,
} from './allocation-policy';
import { coreMovementTypes } from './movement-type';

type SkipReason = (typeof allocationSkipReasons)[number];

interface AllocationTaken {
  stockKeyId: string;
  quantity: string;
}

interface AllocationSkipped {
  stockKeyId: string;
  reason: SkipReason;
}

export interface AllocationResult {
  taken: AllocationTaken[];
  skipped: AllocationSkipped[];
  /** Need minus the taken total. */
  short: string;
}

const ZERO = '0';
const ISSUE_ROUTE_KEY = 'issue_production';

const issueMovementTypes = coreMovementTypes.filter(
  (movementType) => movementType.key === ISSUE_ROUTE_KEY,
);

export const issuableStatuses: ReadonlySet<string> = new Set(
  issueMovementTypes.flatMap((movementType) => movementType.statuses),
);

export const issueSourceLocationTypes: ReadonlySet<string> = new Set(
  issueMovementTypes.flatMap((movementType) => movementType.routes.flatMap((route) => route.from)),
);

/** ADR-0011 step 1: the part of eligibility that is fixed in code. */
function ineligibleReason(candidate: AllocationCandidate): SkipReason | null {
  if (candidate.inHandlingUnit) {
    return 'in_handling_unit';
  }
  if (!issuableStatuses.has(candidate.status)) {
    return 'not_available';
  }
  if (!issueSourceLocationTypes.has(candidate.locationType)) {
    return 'not_issuable_place';
  }
  if (candidate.expired) {
    return 'expired';
  }
  return compareDecimal(candidate.unreserved, ZERO) > 0 ? null : 'no_unreserved_quantity';
}

function orderedBy(
  policy: AllocationPolicy,
  candidates: readonly AllocationCandidate[],
): AllocationCandidate[] {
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

/**
 * Takes stock in the order the policy names until the need is met. Each candidate gives at
 * most its unreserved quantity. The same candidates in any order give the same result.
 */
export function allocateStock(
  policy: AllocationPolicy,
  need: string,
  candidates: readonly AllocationCandidate[],
): AllocationResult {
  const skipped: AllocationSkipped[] = [];
  const eligible: AllocationCandidate[] = [];
  for (const candidate of candidates) {
    const reason = ineligibleReason(candidate);
    if (reason === null) {
      eligible.push(candidate);
    } else {
      skipped.push({ stockKeyId: candidate.stockKeyId, reason });
    }
  }

  const taken: AllocationTaken[] = [];
  let short = need;
  for (const candidate of orderedBy(policy, consistencyRules[policy.consistency](eligible))) {
    if (compareDecimal(short, ZERO) <= 0) {
      skipped.push({ stockKeyId: candidate.stockKeyId, reason: 'need_met' });
      continue;
    }
    const quantity = compareDecimal(candidate.unreserved, short) < 0 ? candidate.unreserved : short;
    taken.push({ stockKeyId: candidate.stockKeyId, quantity });
    short = subtractDecimal(short, quantity);
  }

  skipped.sort((left, right) => (left.stockKeyId < right.stockKeyId ? -1 : 1));
  return { taken, skipped, short };
}
