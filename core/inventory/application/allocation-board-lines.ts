import type { AllocationBoardQuery } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { coverageOf, type Coverage } from '../domain/coverage';
import { isExpired } from '../domain/lot-expiry';
import {
  loadItemStock,
  stockPoolKey,
  type BoardLineRow,
  type ItemStock,
} from '../infra/allocation-board-queries';
import { judgingDayOf } from './allocation-plan';

const ZERO = '0';
const NO_STOCK: ItemStock = { freeByExpiry: new Map(), waiting: ZERO };

/** Days after the business date that a window reaches; the business date itself is day 0. */
const daysAfterToday: Record<AllocationBoardQuery['window'], number | undefined> = {
  next_7_days: 6,
  next_14_days: 13,
  all: undefined,
};

export function windowDays(window: AllocationBoardQuery['window']): number | undefined {
  return daysAfterToday[window];
}

export interface BoardLineCoverage {
  need: string;
  allocated: string;
  waiting: string;
  coverage: Coverage;
}

/** The free and waiting stock of the items the lines ask for, in two queries at most. */
export function loadStockOfLines(
  tx: AppDatabase,
  lines: readonly BoardLineRow[],
): Promise<Map<string, ItemStock>> {
  return loadItemStock(tx, {
    branchIds: [...new Set(lines.map((line) => line.branchId))],
    itemIds: [...new Set(lines.map((line) => line.itemId))],
  });
}

/** The free stock that has not expired on `day`, as allocation judges it. */
function freeOn(day: string, { freeByExpiry }: ItemStock): string {
  return [...freeByExpiry]
    .filter(([expiryDate]) => !isExpired(expiryDate, day))
    .reduce((total, [, quantity]) => addDecimal(total, quantity), ZERO);
}

/** What a line still needs is what was asked, less what was issued; never below zero. */
export function coverageOfLine(
  line: BoardLineRow,
  { stock, today }: { stock: ReadonlyMap<string, ItemStock>; today: string },
): BoardLineCoverage {
  const open = subtractDecimal(line.requestedBase, line.consumedBase);
  const need = compareDecimal(open, ZERO) > 0 ? open : ZERO;
  const itemStock = stock.get(stockPoolKey(line.branchId, line.itemId, line.variantId)) ?? NO_STOCK;
  const { waiting } = itemStock;
  const free = freeOn(judgingDayOf(line, today), itemStock);
  return {
    need,
    allocated: line.heldBase,
    waiting,
    coverage: coverageOf({ need, allocated: line.heldBase, free, waiting }),
  };
}
