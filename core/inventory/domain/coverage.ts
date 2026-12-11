import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { CoverageKind } from '@loomtiq/contracts';

const ZERO = '0';

export interface CoverageInput {
  /** What the request line still needs: asked, less what was issued. */
  need: string;
  /** What the line already holds. */
  allocated: string;
  /** What could be held now. */
  free: string;
  /** What waits on inspection or put-away. */
  waiting: string;
}

export interface Coverage {
  availableToAllocate: string;
  /** What is missing even when everything waiting is released. */
  gap: string;
  kind: CoverageKind;
}

function atLeastZero(value: string): string {
  return compareDecimal(value, ZERO) > 0 ? value : ZERO;
}

function lesserOf(left: string, right: string): string {
  return compareDecimal(left, right) < 0 ? left : right;
}

/**
 * How far stock covers a line. The kind is the first that covers what is still to be
 * allocated, in the order allocated, can allocate, waiting on inspection, short.
 */
export function coverageOf(input: CoverageInput): Coverage {
  const remaining = atLeastZero(subtractDecimal(input.need, input.allocated));
  const availableToAllocate = lesserOf(remaining, atLeastZero(input.free));
  const gap = atLeastZero(
    subtractDecimal(remaining, addDecimal(availableToAllocate, atLeastZero(input.waiting))),
  );
  if (compareDecimal(remaining, ZERO) === 0) {
    return { availableToAllocate, gap, kind: 'allocated' };
  }
  if (compareDecimal(availableToAllocate, remaining) === 0) {
    return { availableToAllocate, gap, kind: 'can_allocate' };
  }
  return {
    availableToAllocate,
    gap,
    kind: compareDecimal(gap, ZERO) === 0 ? 'waiting_on_inspection' : 'short',
  };
}
