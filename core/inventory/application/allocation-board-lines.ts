import type { AllocationBoardQuery } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { coverageOf, type Coverage } from '../domain/coverage';
import {
  loadItemStock,
  stockPoolKey,
  type BoardLineRow,
  type ItemStock,
} from '../infra/allocation-board-queries';

const ZERO = '0';
const NO_STOCK: ItemStock = { free: ZERO, waiting: ZERO };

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

/** The free and waiting stock of the items the lines ask for, in one grouped query. */
export function loadStockOfLines(
  tx: AppDatabase,
  lines: readonly BoardLineRow[],
): Promise<Map<string, ItemStock>> {
  return loadItemStock(tx, {
    branchIds: [...new Set(lines.map((line) => line.branchId))],
    itemIds: [...new Set(lines.map((line) => line.itemId))],
  });
}

/** What a line still needs is what was asked, less what was issued; never below zero. */
export function coverageOfLine(
  line: BoardLineRow,
  stock: ReadonlyMap<string, ItemStock>,
): BoardLineCoverage {
  const open = subtractDecimal(line.requestedBase, line.consumedBase);
  const need = compareDecimal(open, ZERO) > 0 ? open : ZERO;
  const { free, waiting } =
    stock.get(stockPoolKey(line.branchId, line.itemId, line.variantId)) ?? NO_STOCK;
  return {
    need,
    allocated: line.heldBase,
    waiting,
    coverage: coverageOf({ need, allocated: line.heldBase, free, waiting }),
  };
}
