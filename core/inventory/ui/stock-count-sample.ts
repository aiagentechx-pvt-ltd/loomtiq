import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { Quantity, StockCountReview } from '@loomtiq/contracts';

type CountLine = StockCountReview['lines'][number];

/** Stock on a place that a new count can pick up. Opening copies it into numbered lines. */
type StockCountSampleStock = Omit<
  CountLine,
  'countLineId' | 'lineNo' | 'counted' | 'variance' | 'countedBy' | 'countedAt'
>;

/** The data behind `MemoryStockCountApi`. Neutral words only: core knows no industry. */
export interface StockCountSample {
  businessDate: string;
  /** Each count as the reviewer sees it; the sheet is derived from it. */
  counts: readonly StockCountReview[];
  /** What opening a count on these places finds. */
  stock: readonly StockCountSampleStock[];
}

const idKind = {
  count: 1,
  line: 2,
  item: 3,
  place: 4,
  user: 5,
  movement: 6,
} as const;

export function stockCountSampleId(kind: keyof typeof idKind, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(idKind[kind]).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const businessDate = '2026-12-11';
const frozenAt = `${businessDate}T07:00:00.000Z`;
const counter = { id: stockCountSampleId('user', 1), name: 'Counter' };
const itemA = { id: stockCountSampleId('item', 1), code: 'item_a', name: 'Item A' };
const itemB = { id: stockCountSampleId('item', 2), code: 'item_b', name: 'Item B' };
const placeA1 = { id: stockCountSampleId('place', 1), code: 'STO-A1' };
const placeA2 = { id: stockCountSampleId('place', 2), code: 'STO-A2' };
const placeA3 = { id: stockCountSampleId('place', 3), code: 'STO-A3' };
const placeB1 = { id: stockCountSampleId('place', 4), code: 'STO-B1' };
const lineIdStride = 100;

function pieces(value: string): Quantity {
  return { value, unit: 'PCE' };
}

function stockLine(
  place: { id: string; code: string },
  item: typeof itemA,
  onHand: string,
): StockCountSampleStock {
  return {
    place,
    item,
    variant: null,
    status: 'available',
    statusReason: null,
    baseUnit: 'PCE',
    expected: pieces(onHand),
    reserved: pieces('0'),
  };
}

function countedLine(
  position: { index: number; lineNo: number },
  stock: StockCountSampleStock,
  counted: string | null,
): CountLine {
  const entered = counted === null ? null : pieces(counted);
  return {
    ...stock,
    countLineId: stockCountSampleId('line', position.index * lineIdStride + position.lineNo),
    lineNo: position.lineNo,
    counted: entered,
    variance:
      counted === null
        ? null
        : { value: subtractDecimal(counted, stock.expected.value), unit: 'PCE' },
    countedBy: entered === null ? null : counter,
    countedAt: entered === null ? null : `${businessDate}T08:00:00.000Z`,
  };
}

/** The lines whose counted quantity differs from the expected one. */
export function varianceLines(lines: readonly CountLine[]): CountLine[] {
  return lines.filter(
    (line) => line.variance !== null && compareDecimal(line.variance.value, '0') !== 0,
  );
}

/** A count as the reviewer sees it, numbered from its index, with its totals worked out from its lines. */
export function buildStockCount(
  index: number,
  fields: Pick<StockCountReview, 'state' | 'blind' | 'places'> &
    Partial<Pick<StockCountReview, 'postedOn' | 'postedMovementIds'>>,
  lines: readonly CountLine[],
): StockCountReview {
  return {
    stockCountId: stockCountSampleId('count', index),
    number: `CNT-${String(index).padStart(5, '0')}`,
    itemCount: 0,
    lineCount: lines.length,
    countedLineCount: lines.filter((line) => line.counted !== null).length,
    openedOn: businessDate,
    frozenAt,
    openedBy: counter,
    version: 1,
    note: null,
    cancelReasonCode: null,
    postedOn: null,
    postedMovementIds: [],
    lines: [...lines],
    varianceLineCount: varianceLines(lines).length,
    ...fields,
  };
}

const lineA1 = stockLine(placeA1, itemA, '10');
const lineA2 = stockLine(placeA2, itemA, '8');
const lineB2 = stockLine(placeA2, itemB, '5');
const lineA3 = stockLine(placeA3, itemA, '4');

export const stockCountSample: StockCountSample = {
  businessDate,
  counts: [
    buildStockCount(1, { state: 'counting', blind: true, places: [placeA1] }, [
      countedLine({ index: 1, lineNo: 1 }, lineA1, null),
      countedLine({ index: 1, lineNo: 2 }, stockLine(placeA1, itemB, '3'), '3'),
    ]),
    buildStockCount(2, { state: 'review', blind: false, places: [placeA2] }, [
      countedLine({ index: 2, lineNo: 1 }, lineA2, '7'),
      countedLine({ index: 2, lineNo: 2 }, lineB2, '5'),
    ]),
    buildStockCount(
      3,
      {
        state: 'posted',
        blind: false,
        places: [placeA3],
        postedOn: businessDate,
        postedMovementIds: [stockCountSampleId('movement', 1)],
      },
      [countedLine({ index: 3, lineNo: 1 }, lineA3, '3')],
    ),
  ],
  stock: [stockLine(placeB1, itemA, '6')],
};
