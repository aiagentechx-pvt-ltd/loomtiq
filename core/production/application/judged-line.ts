import { productionOrderLimitSides } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import type { JudgedLine } from '../domain';
import { deviationsOfLine, dispensingsOfLine } from '../infra/dispensing-repository';
import type { OrderLineRow } from '../infra/order-repository';
import { lookUpItems } from './item-lookup';
import { plainFigure } from './plain-figure';
import type { ProductionPorts } from './ports';

/** What was dispensed against a line, less what was reversed. */
async function dispensedTotalOf(tx: AppDatabase, line: OrderLineRow): Promise<Quantity> {
  const dispensings = await dispensingsOfLine(tx, line.id);
  const value = dispensings.reduce(
    (total, { quantityValue, reversesId }) =>
      reversesId === null
        ? addDecimal(total, quantityValue)
        : subtractDecimal(total, quantityValue),
    '0',
  );
  return { value: plainFigure(value), unit: line.baseUnit };
}

/** The newest accepted limit of each side. */
async function deviationsInForce(
  tx: AppDatabase,
  orderLineId: string,
): Promise<JudgedLine['deviations']> {
  const deviations = await deviationsOfLine(tx, orderLineId);
  return productionOrderLimitSides.flatMap((side) => {
    const latest = deviations.find((deviation) => deviation.side === side);
    return latest === undefined
      ? []
      : {
          side,
          quantity: { value: plainFigure(latest.limitValue), unit: latest.limitUnit },
          acceptedById: latest.createdBy,
        };
  });
}

/** A line as its limits are judged. The caller holds the order, so the total stays as it is read. */
export async function judgedLineOf(
  tx: AppDatabase,
  line: OrderLineRow,
  ports: ProductionPorts,
): Promise<JudgedLine> {
  const { items } = await lookUpItems(tx, ports, [line]);
  const item = items.get(line.itemId);
  if (item === undefined) {
    throw new Error(`The host's lookup does not know item ${line.itemId}.`);
  }
  const { lineNumber, roundedValue, baseUnit, underPercent, overPercent } = line;
  return {
    lineNumber,
    rounded: roundedValue === null ? null : { value: plainFigure(roundedValue), unit: baseUnit },
    baseDecimals: item.baseDecimals,
    underPercent,
    overPercent,
    deviations: await deviationsInForce(tx, line.id),
    dispensed: await dispensedTotalOf(tx, line),
  };
}
