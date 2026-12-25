import type { CreateInspectionRequestInput, ReceiveResult } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import type { AcceptedLine } from './accepted-lines';
import type { ReceiveLinesToPost } from './received-unit-posting';

type RequestStockKey = CreateInspectionRequestInput['stockKeys'][number];

/** A goods receipt line with something on hold: one stock key, or one key for each held unit. */
export interface HeldLine {
  readonly line: AcceptedLine;
  readonly itemId: string;
  /** The key of a line without units; null for a line made of units. */
  readonly stockKeyId: string | null;
  /** The held units' keys in key order, each with its own sent quantity; empty for a line without units. */
  readonly stockKeys: readonly RequestStockKey[];
  /** What the request covers, in the line's unit: the sum of the held units' quantities, or the line's accepted quantity. */
  readonly quantityValue: string;
}

/** A result that landed on hold awaiting a quality decision needs an inspection request. */
function awaitsQuality(result: ReceiveResult['lines'][number]): boolean {
  return result.status === 'quality_hold' && result.statusReason === 'awaiting_qc';
}

function byStockKeyId(left: RequestStockKey, right: RequestStockKey): number {
  if (left.stockKeyId === right.stockKeyId) {
    return 0;
  }
  return left.stockKeyId < right.stockKeyId ? -1 : 1;
}

/** The keys of a line's held units as one request: in key order, with their exact sum. */
function heldUnits(
  keys: readonly RequestStockKey[],
): Pick<HeldLine, 'stockKeys' | 'quantityValue'> {
  return {
    stockKeys: [...keys].sort(byStockKeyId),
    quantityValue: keys.reduce((total, { quantity }) => addDecimal(total, quantity.value), '0'),
  };
}

/**
 * The held results grouped by the receipt line they came from, in order of first appearance. Each
 * unit's key takes the quantity and the lot of the receive line sent at its index. Results with no origin, or
 * not held, are left out.
 */
export function heldLinesOf(
  results: readonly ReceiveResult['lines'][number][],
  toPost: ReceiveLinesToPost,
): HeldLine[] {
  const held = new Map<AcceptedLine, HeldLine>();
  const unitKeys = new Map<AcceptedLine, RequestStockKey[]>();
  results.forEach((result, index) => {
    const origin = toPost.origins[index];
    const sent = toPost.lines[index];
    if (!origin || !sent || !awaitsQuality(result)) {
      return;
    }
    const { line, unit } = origin;
    if (!held.has(line)) {
      held.set(line, {
        line,
        itemId: result.itemId,
        stockKeyId: unit === null ? result.toStockKeyId : null,
        stockKeys: [],
        quantityValue: line.accepted,
      });
    }
    if (unit !== null) {
      const keys = unitKeys.get(line) ?? [];
      keys.push({
        stockKeyId: result.toStockKeyId,
        handlingUnitCode: unit.code,
        ...(sent.lot ? { lotCode: sent.lot.code } : {}),
        quantity: sent.quantity,
      });
      unitKeys.set(line, keys);
    }
  });
  return [...held.values()].map((entry) => {
    const keys = unitKeys.get(entry.line);
    return keys === undefined ? entry : { ...entry, ...heldUnits(keys) };
  });
}
