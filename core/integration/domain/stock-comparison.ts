import type { Quantity, StockCheck } from '@loomtiq/contracts';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';

const ZERO = '0';

interface StockOfPlace {
  readonly itemCode: string;
  readonly locationCode: string;
  /** The value can be below zero here, never in a file. */
  readonly quantity: Quantity;
}

export interface StockTotal extends StockOfPlace {
  readonly lastChangedAt: Date;
}

type StockResult = StockCheck['rows'][number]['result'];

export interface StockDifference {
  readonly itemCode: string;
  readonly locationCode: string;
  readonly here: Quantity | null;
  readonly there: Quantity | null;
  /** Here less there, when both are in one unit. */
  readonly difference: Quantity | null;
  readonly result: StockResult;
}

export interface StockComparison {
  readonly totals: StockCheck['totals'];
  /** Only the places that do not match. */
  readonly rows: readonly StockDifference[];
}

const countOfResult = {
  mismatched: 'mismatched',
  in_flight: 'inFlight',
  unit_differs: 'unitDiffers',
  only_here: 'onlyHere',
  only_there: 'onlyThere',
} as const satisfies Record<StockResult, keyof StockCheck['totals']>;

/** Master data keeps codes unique without regard to case. */
const keyOf = ({ itemCode, locationCode }: StockOfPlace): string =>
  JSON.stringify([itemCode.toLowerCase(), locationCode.toLowerCase()]);

const isZero = (quantity: Quantity): boolean => compareDecimal(quantity.value, ZERO) === 0;

function assertOneUnit(left: StockOfPlace, right: StockOfPlace): void {
  if (left.quantity.unit !== right.quantity.unit) {
    throw new Error(
      `Item ${left.itemCode} at ${left.locationCode} is totalled in ${left.quantity.unit} and in ${right.quantity.unit}.`,
    );
  }
}

/** One total per item and place code: a place code can repeat in a branch. */
function addUp(totals: readonly StockTotal[]): Map<string, StockTotal> {
  const byKey = new Map<string, StockTotal>();
  for (const total of totals) {
    const key = keyOf(total);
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

/** The first rule that fits decides (design/integration-design.md section 15). */
function resultOf(
  here: StockTotal | undefined,
  there: StockOfPlace | undefined,
  takenAt: Date,
): StockResult | 'matched' {
  if (here && there && here.quantity.unit !== there.quantity.unit) {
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

function differenceOf(here: Quantity | null, there: Quantity | null): Quantity | null {
  if (here === null || there === null || here.unit !== there.unit) {
    return null;
  }
  return { value: subtractDecimal(here.value, there.value), unit: here.unit };
}

/**
 * Compares the stock here with the rows of a stock file, by item and place code.
 * A place that is empty here and not in the file is left out.
 */
export function compareStock(stock: {
  readonly here: readonly StockTotal[];
  readonly there: readonly StockOfPlace[];
  /** When the external system's stock was read. A place that changed here since is in flight. */
  readonly takenAt: Date;
}): StockComparison {
  const hereByKey = addUp(stock.here);
  const thereByKey = new Map(stock.there.map((row) => [keyOf(row), row]));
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
  for (const [key, place] of new Map<string, StockOfPlace>([...thereByKey, ...hereByKey])) {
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
      itemCode: place.itemCode,
      locationCode: place.locationCode,
      ...quantities,
      difference: differenceOf(quantities.here, quantities.there),
      result,
    });
  }
  return { totals, rows };
}
