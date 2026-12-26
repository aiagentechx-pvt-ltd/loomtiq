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
import type { ProductionPorts } from './ports';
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

/** The newest accepted limit of each side of a line. `deviations` are the newest first. */
const deviationsInForce = (
  deviations: readonly DeviationRow[],
  line: OrderLineRow,
): JudgedLine['deviations'] =>
  productionOrderLimitSides.flatMap((side) => {
    const latest = deviations.find(
      (deviation) => deviation.orderLineId === line.id && deviation.side === side,
    );
    return latest === undefined
      ? []
      : {
          side,
          quantity: { value: plainFigure(latest.limitValue), unit: latest.limitUnit },
          acceptedById: latest.createdBy,
        };
  });

/** Lines as their limits are judged, by the id of the line. The caller holds the order, so the totals stay as they are read. */
export async function judgedLinesOf(
  tx: AppDatabase,
  lines: readonly OrderLineRow[],
  ports: ProductionPorts,
): Promise<Map<string, JudgedLine>> {
  if (lines.length === 0) {
    return new Map();
  }
  const lineIds = [...new Set(lines.map(({ id }) => id))];
  const { items } = await lookUpItems(tx, ports, lines);
  const deviations = await deviationsOfLines(tx, lineIds);
  const dispensings = await dispensingsOfLines(tx, lineIds);
  const judged = lines.map((line): [string, JudgedLine] => {
    const item = items.get(line.itemId);
    if (item === undefined) {
      throw new Error(`The host's lookup does not know item ${line.itemId}.`);
    }
    const { lineNumber, roundedValue, baseUnit, underPercent, overPercent } = line;
    return [
      line.id,
      {
        lineNumber,
        rounded:
          roundedValue === null ? null : { value: plainFigure(roundedValue), unit: baseUnit },
        baseDecimals: item.baseDecimals,
        underPercent,
        overPercent,
        deviations: deviationsInForce(deviations, line),
        dispensed: dispensedTotal(dispensings, line),
      },
    ];
  });
  return new Map(judged);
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
