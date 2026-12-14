import { subtractDecimal } from '@loomtiq/decimal';

const COUNTING_STATE = 'counting';
const REVIEW_STATE = 'review';

/** Whether a stock count in this state may take the named action. */
export function stockCountAllows(state: string, action: string): boolean {
  if (action === 'record' || action === 'finish') {
    return state === COUNTING_STATE;
  }
  if (action === 'post') {
    return state === REVIEW_STATE;
  }
  if (action === 'cancel') {
    return state === COUNTING_STATE || state === REVIEW_STATE;
  }
  return false;
}

/** Counted minus expected, in the item's base unit. */
export function countVariance(expectedBase: string, countedBase: string): string {
  return subtractDecimal(countedBase, expectedBase);
}
