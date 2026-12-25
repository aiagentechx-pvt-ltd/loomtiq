import type { HandlingUnitView, PickOrder, StockLine } from '@loomtiq/contracts';

/** The stock of one item at one place in the order to pick it. The web page wires the read; shipping reads no inventory. */
export type LoadOrderedStock = (itemId: string, placeId: string) => Promise<PickOrder>;

/** What the pick order says of one loose stock key or one whole unit. */
export interface PickFacts {
  readonly lotCode: string | null;
  /** The lot's, or the earliest one in a unit. */
  readonly expiryDate: string | null;
  /** Expired, or with less life left than a dispatch needs: it cannot be picked. */
  readonly belowMinimumLife: boolean;
  /** No stock of the item that can be picked expires before it. */
  readonly isFirstToExpire: boolean;
}

/** By stock key id or handling unit id, in the order to pick. Empty when the policy gives no order. */
export type PickFactsById = ReadonlyMap<string, PickFacts>;

export function pickFactsOf({ ordered, rows }: PickOrder): PickFactsById {
  if (!ordered) {
    return new Map();
  }
  const first = rows.find((row) => !row.belowMinimumLife);
  return new Map(
    rows.map((row) => [
      row.kind === 'loose' ? row.stockKeyId : row.handlingUnit.id,
      {
        lotCode: row.lot?.code ?? null,
        expiryDate: row.expiryDate,
        belowMinimumLife: row.belowMinimumLife,
        isFirstToExpire: row.expiryDate === first?.expiryDate,
      },
    ]),
  );
}

/** The items that need an order: stock without a lot has no expiry date. Each id once. */
export function itemsWithLots(stock: readonly StockLine[]): string[] {
  return [...new Set(stock.flatMap(({ item, lot }) => (lot === null ? [] : [item.id])))];
}

/** Without facts, the rows as they came. With them, the items stay in the order met; the rows of each follow its pick order, those it does not name last. */
export function inPickOrder(rows: readonly StockLine[], facts: PickFactsById): StockLine[] {
  if (facts.size === 0) {
    return [...rows];
  }
  const positions = new Map([...facts.keys()].map((id, index) => [id, index]));
  const positionOf = (row: StockLine) => positions.get(row.stockKeyId) ?? positions.size;
  const itemIds = [...new Set(rows.map(({ item }) => item.id))];
  return itemIds.flatMap((itemId) =>
    rows
      .filter(({ item }) => item.id === itemId)
      .sort((one, other) => positionOf(one) - positionOf(other)),
  );
}

/** What the orders of a unit's items say of the unit as a whole; null when none names it. */
export function unitPickFacts(
  unit: Pick<HandlingUnitView, 'id'>,
  orders: readonly PickOrder[],
): PickFacts | null {
  const found = orders.flatMap((order) => pickFactsOf(order).get(unit.id) ?? []);
  // Every order gives a unit the same date and lot, those of its whole tree. Only the rest differs by item.
  const [one] = found;
  return one === undefined
    ? null
    : {
        ...one,
        belowMinimumLife: found.some((facts) => facts.belowMinimumLife),
        isFirstToExpire: found.every((facts) => facts.isFirstToExpire),
      };
}
