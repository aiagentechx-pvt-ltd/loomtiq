import type { Quantity, SignedQuantity, StockCheck } from '@loomtiq/contracts';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';

const ZERO = '0';

interface StockKey {
  readonly itemCode: string;
  readonly locationCode: string;
}

interface StockFileRow extends StockKey {
  readonly quantity: Quantity;
}

export interface StockTotal extends StockKey {
  /** The value can be below zero. */
  readonly quantity: SignedQuantity;
  readonly lastChangedAt: Date;
}

type StockResult = StockCheck['rows'][number]['result'];

interface StockDifference extends StockKey {
  readonly here: SignedQuantity | null;
  readonly there: Quantity | null;
  /** Here less there, when both are in one unit. */
  readonly difference: SignedQuantity | null;
  readonly result: StockResult;
}

interface StockComparison {
  readonly totals: StockCheck['totals'];
  /** Only the items and locations that do not match. */
  readonly rows: readonly StockDifference[];
}

const countOfResult = {
  mismatched: 'mismatched',
  in_flight: 'inFlight',
  unit_differs: 'unitDiffers',
  only_here: 'onlyHere',
  only_there: 'onlyThere',
} as const satisfies Record<StockResult, keyof StockCheck['totals']>;

/** Master data keeps codes unique without regard to case. An import refuses a file that repeats a key. */
export const stockKeyOf = ({ itemCode, locationCode }: StockKey): string =>
  JSON.stringify([itemCode.toLowerCase(), locationCode.toLowerCase()]);

const sameUnit = (left: SignedQuantity, right: SignedQuantity): boolean =>
  left.unit.toLowerCase() === right.unit.toLowerCase();

const isZero = (quantity: SignedQuantity): boolean => compareDecimal(quantity.value, ZERO) === 0;

function assertOneUnit(left: StockTotal, right: StockTotal): void {
  if (!sameUnit(left.quantity, right.quantity)) {
    throw new Error(
      `Item ${left.itemCode} at ${left.locationCode} is totalled in ${left.quantity.unit} and in ${right.quantity.unit}.`,
    );
  }
}

/** One total per item and location code: a location code can repeat in a branch. */
function addUp(totals: readonly StockTotal[]): Map<string, StockTotal> {
  const byKey = new Map<string, StockTotal>();
  for (const total of totals) {
    const key = stockKeyOf(total);
    const earlier = byKey.get(key);
    if (earlier === undefined) {
      byKey.set(key, total);
      continue;
    }
    assertOneUnit(earlier, total);
    byKey.set(key, {
      ...earlier,
      quantity: {
        value: addDecimal(earlier.quantity.value, total.quantity.value),
        unit: earlier.quantity.unit,
      },
      lastChangedAt:
        total.lastChangedAt > earlier.lastChangedAt ? total.lastChangedAt : earlier.lastChangedAt,
    });
  }
  return byKey;
}

/** The file's rows by key. The import refuses a file that repeats one, so a second row is a fault. */
function rowsByKey(rows: readonly StockFileRow[]): Map<string, StockFileRow> {
  const byKey = new Map<string, StockFileRow>();
  for (const row of rows) {
    const key = stockKeyOf(row);
    if (byKey.has(key)) {
      throw new Error(`Item ${row.itemCode} at ${row.locationCode} is twice in the stock file.`);
    }
    byKey.set(key, row);
  }
  return byKey;
}

/**
 * The counts of design/integration-design.md section 15. In flight comes before only here and only
 * there: stock that came or went after the file was read is not a difference yet.
 */
function resultOf(
  here: StockTotal | undefined,
  there: StockFileRow | undefined,
  takenAt: Date,
): StockResult | 'matched' {
  if (here && there && !sameUnit(here.quantity, there.quantity)) {
    return 'unit_differs';
  }
  const hereValue = here?.quantity.value ?? ZERO;
  if (compareDecimal(hereValue, there?.quantity.value ?? ZERO) === 0) {
    return 'matched';
  }
  if (here && here.lastChangedAt > takenAt) {
    return 'in_flight';
  }
  if (!there) {
    return 'only_here';
  }
  return compareDecimal(hereValue, ZERO) === 0 ? 'only_there' : 'mismatched';
}

function differenceOf(here: SignedQuantity | null, there: Quantity | null): SignedQuantity | null {
  if (here === null || there === null || !sameUnit(here, there)) {
    return null;
  }
  return { value: subtractDecimal(here.value, there.value), unit: here.unit };
}

/**
 * Compares the stock here with the rows of a stock file, by item and location code.
 * An item and location that is empty here and not in the file is left out.
 */
export function compareStock(stock: {
  readonly here: readonly StockTotal[];
  readonly there: readonly StockFileRow[];
  /** When the external system's stock was read. A balance that changed here since is in flight. */
  readonly takenAt: Date;
}): StockComparison {
  const hereByKey = addUp(stock.here);
  const thereByKey = rowsByKey(stock.there);
  const totals = {
    compared: 0,
    matched: 0,
    mismatched: 0,
    inFlight: 0,
    unitDiffers: 0,
    onlyHere: 0,
    onlyThere: 0,
  };
  const rows: StockDifference[] = [];
  for (const [key, { itemCode, locationCode }] of new Map<string, StockKey>([
    ...thereByKey,
    ...hereByKey,
  ])) {
    const here = hereByKey.get(key);
    const there = thereByKey.get(key);
    if (!there && here && isZero(here.quantity)) {
      continue;
    }
    totals.compared += 1;
    const result = resultOf(here, there, stock.takenAt);
    if (result === 'matched') {
      totals.matched += 1;
      continue;
    }
    totals[countOfResult[result]] += 1;
    const quantities = { here: here?.quantity ?? null, there: there?.quantity ?? null };
    rows.push({
      itemCode,
      locationCode,
      ...quantities,
      difference: differenceOf(quantities.here, quantities.there),
      result,
    });
  }
  return { totals, rows };
}
