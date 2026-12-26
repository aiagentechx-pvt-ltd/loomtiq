import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import { assertSameUnit } from './same-unit';

/** Stock as it can be told apart in what an order was given: one lot of one item and variant. */
export interface LotOfItem {
  readonly itemId: string;
  readonly variantId: string | null;
  readonly lotId: string | null;
}

interface PostedLine extends LotOfItem {
  /** The stock that the line took from or added to. */
  readonly stockKeyId: string;
  /** What the line did to stock. On a reversal, what it undoes. */
  readonly effect: 'consumed' | 'produced' | 'other';
  /** In the base unit of the item. */
  readonly quantity: Quantity;
}

/** A stock movement that inventory posted for an order or for its material request. */
export interface PostedMovement {
  readonly movementId: string;
  readonly movementType: string;
  /** Set on a reversal: its lines take away what the lines of that movement did. */
  readonly reversalOf: string | null;
  readonly lines: readonly PostedLine[];
}

/** Copies of inventory's movement types: stock brought to a production place, and stock taken back. */
const ISSUED = 'issue_production';
const RETURNED = 'return_production';
/** Its movement type for bulk that a packing brings to the production place. */
const MOVED = 'transfer';

type Change = 'adds' | 'takes' | 'none';

/** What a reversal does, by what it undoes. */
const opposite = { adds: 'takes', takes: 'adds', none: 'none' } as const;

/** What a line of this movement type does to the stock that lies ready for the order. */
function changeBy(movementType: string, effect: PostedLine['effect']): Change {
  if (effect === 'consumed' || movementType === RETURNED) {
    return 'takes';
  }
  return movementType === ISSUED ? 'adds' : 'none';
}

function applyTo(left: string, change: Change, value: string): string {
  switch (change) {
    case 'adds':
      return addDecimal(left, value);
    case 'takes':
      return subtractDecimal(left, value);
    case 'none':
      return left;
  }
}

export const isSameLot = (one: LotOfItem, other: LotOfItem) =>
  one.itemId === other.itemId && one.variantId === other.variantId && one.lotId === other.lotId;

/**
 * What was brought of a lot for an order, less what was used and what went back. Below zero when more
 * was used than was brought for this order. A movement does not say for which line of the order it
 * was made, so lines of one item share the figure.
 */
export function leftoverOf(
  movements: readonly PostedMovement[],
  lot: LotOfItem,
  baseUnit: string,
): Quantity {
  const typeOf = new Map(movements.map((posted) => [posted.movementId, posted.movementType]));
  let left = '0';
  for (const { movementId, movementType, reversalOf, lines } of movements) {
    const undoneType = reversalOf === null ? movementType : typeOf.get(reversalOf);
    if (undoneType === undefined) {
      throw new Error(`Movement ${movementId} reverses ${reversalOf}, which is not of the order.`);
    }
    for (const { effect, quantity } of lines.filter((posted) => isSameLot(posted, lot))) {
      assertSameUnit(quantity.unit, baseUnit);
      const change = changeBy(undoneType, effect);
      left = applyTo(left, reversalOf === null ? change : opposite[change], quantity.value);
    }
  }
  return { value: left, unit: baseUnit };
}

/**
 * The movements with every move of bulk read as an issue. A leftover leaves such a move out, because
 * the store takes bulk back by a move of its own. What undoes the move has to count it.
 */
export const withMovesAsIssues = (movements: readonly PostedMovement[]): PostedMovement[] =>
  movements.map((posted) =>
    posted.movementType === MOVED ? { ...posted, movementType: ISSUED } : posted,
  );

/** Whether a movement brought stock to a production place. Read moves as issues first where they count. */
export const isIssue = ({ movementType }: PostedMovement) => movementType === ISSUED;
