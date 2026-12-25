import {
  productionFloorErrors,
  productionOrderLimitSides,
  shelfLifeErrors,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import type { JudgedLine } from '../domain';
import {
  deviationsOfLines,
  dispensingsOfLines,
  type DeviationRow,
  type DispensingRow,
} from '../infra/dispensing-repository';
import type { OrderLineRow } from '../infra/order-repository';
import { LINE_FIELD, QUANTITY_FIELD, STOCK_FIELD } from './held-line';
import { lookUpItems } from './item-lookup';
import { plainFigure } from './plain-figure';
import type { ItemRecord, ProductionPorts } from './ports';
import { itemIn } from './recipe-copy';
import type { ProductionError } from './refusal';

/** What was dispensed against a line, less what was reversed. */
function dispensedTotal(dispensings: readonly DispensingRow[], line: OrderLineRow): Quantity {
  const value = dispensings
    .filter(({ orderLineId }) => orderLineId === line.id)
    .reduce(
      (total, { quantityValue, reversesId }) =>
        reversesId === null
          ? addDecimal(total, quantityValue)
          : subtractDecimal(total, quantityValue),
      '0',
    );
  return { value: plainFigure(value), unit: line.baseUnit };
}

/** A row whose side is one that the contract knows. */
type DeviationInForce = DeviationRow & Pick<JudgedLine['deviations'][number], 'side'>;

/** The newest accepted limit of each side of a line. `deviations` are the newest first. */
const deviationsInForce = (
  deviations: readonly DeviationRow[],
  line: OrderLineRow,
): DeviationInForce[] =>
  productionOrderLimitSides.flatMap((side) => {
    const accepted = deviations.find(
      (deviation) => deviation.orderLineId === line.id && deviation.side === side,
    );
    return accepted === undefined ? [] : { ...accepted, side };
  });

const limitOf = ({ side, limitValue, limitUnit, createdBy }: DeviationInForce) => ({
  side,
  quantity: { value: plainFigure(limitValue), unit: limitUnit },
  acceptedById: createdBy,
});

/** A line as its limits are judged, with the rows of the limits that are in force on it. */
export interface Judgement {
  readonly judged: JudgedLine;
  readonly deviations: readonly DeviationRow[];
}

/** Reads what was dispensed and accepted for these lines, and gives how each of them is judged. The caller holds the order, so the totals stay as they are read. */
export async function lineJudgeOf(
  tx: AppDatabase,
  lines: readonly OrderLineRow[],
  items: ReadonlyMap<string, ItemRecord>,
): Promise<(line: OrderLineRow) => Judgement> {
  const lineIds = [...new Set(lines.map(({ id }) => id))];
  const accepted = await deviationsOfLines(tx, lineIds);
  const dispensings = await dispensingsOfLines(tx, lineIds);
  return (line) => {
    const { lineNumber, roundedValue, baseUnit, underPercent, overPercent } = line;
    const deviations = deviationsInForce(accepted, line);
    const judged = {
      lineNumber,
      rounded: roundedValue === null ? null : { value: plainFigure(roundedValue), unit: baseUnit },
      baseDecimals: itemIn(items, line.itemId).baseDecimals,
      underPercent,
      overPercent,
      deviations: deviations.map(limitOf),
      dispensed: dispensedTotal(dispensings, line),
    };
    return { judged, deviations };
  };
}

/** Lines as their limits are judged, by the id of the line. */
export async function judgedLinesOf(
  tx: AppDatabase,
  lines: readonly OrderLineRow[],
  ports: ProductionPorts,
): Promise<Map<string, JudgedLine>> {
  if (lines.length === 0) {
    return new Map();
  }
  const { items } = await lookUpItems(tx, ports, lines);
  const judge = await lineJudgeOf(tx, lines, items);
  return new Map(lines.map((line) => [line.id, judge(line).judged]));
}

/** One line as its limits are judged. */
export async function judgedLineOf(
  tx: AppDatabase,
  line: OrderLineRow,
  ports: ProductionPorts,
): Promise<JudgedLine> {
  const judged = (await judgedLinesOf(tx, [line], ports)).get(line.id);
  if (judged === undefined) {
    throw new Error(`Order line ${line.id} was not judged.`);
  }
  return judged;
}

/** Which field of a dispensing a refusal is about. */
export function refusedFieldOf(refusal: ProductionError): string {
  const { stockHeld, aboveUpperLimit } = productionFloorErrors;
  if (refusal === stockHeld || refusal === shelfLifeErrors.stockExpired) {
    return STOCK_FIELD;
  }
  return refusal === aboveUpperLimit ? QUANTITY_FIELD : LINE_FIELD;
}
