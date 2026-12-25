import type { Quantity } from '@loomtiq/quantity';
import { lineLimits, type FinalFigures, type JudgedLine } from '../domain';
import type { DeviationRow } from '../infra/dispensing-repository';
import type { StatusEventRow } from '../infra/order-queries';
import type {
  OrderLineCopy,
  OrderLineRow,
  OrderOutputCopy,
  OrderRow,
} from '../infra/order-repository';
import type { NamesIn } from './item-lookup';
import { plainFigure } from './plain-figure';
import type { OrderPosting } from './ports';

/** What the list and the detail both show of an order. */
export const orderFieldsOf = (order: OrderRow, nameOf: NamesIn) => ({
  orderId: order.id,
  number: order.number,
  ...nameOf(order),
  quantity: { value: plainFigure(order.quantityValue), unit: order.quantityUnit },
  status: order.status,
  neededBy: order.neededBy,
});

const recipePartOf = (line: OrderLineCopy, nameOf: NamesIn) => ({
  lineNo: line.lineNumber,
  packedOutputNo: line.packedOutputNumber,
  ...nameOf(line),
  stage: line.stage,
  linkAttributeKey: line.linkAttributeKey,
  linkRule: line.linkRule,
  exact: { value: plainFigure(line.exactValue), unit: line.exactUnit },
});

const plainQuantity = ({ value, unit }: Quantity) => ({ value: plainFigure(value), unit });

/** What the line asks for and its limits. All three are null on a linked line. */
const limitsView = (judged: Parameters<typeof lineLimits>[0]) => {
  const limits = lineLimits(judged);
  return {
    rounded: judged.rounded,
    lowerLimit: limits && plainQuantity(limits.lower),
    upperLimit: limits && plainQuantity(limits.upper),
  };
};

/** A line that the release would copy. Nothing can be dispensed against it yet. */
export const previewLineView = (line: OrderLineCopy, baseDecimals: number, nameOf: NamesIn) => ({
  lineId: null,
  ...recipePartOf(line, nameOf),
  extraReasonCode: null,
  ...limitsView({
    rounded:
      line.roundedValue === null
        ? null
        : { value: plainFigure(line.roundedValue), unit: line.baseUnit },
    baseDecimals,
    underPercent: line.underPercent,
    overPercent: line.overPercent,
    deviations: [],
  }),
  deviations: [],
  dispensed: { value: '0', unit: line.baseUnit },
  finished: null,
});

const finishOf = ({ finishedAt, finishedById, finishedByName }: OrderLineRow) =>
  finishedAt === null
    ? null
    : { by: { id: finishedById, name: finishedByName }, at: finishedAt.toISOString() };

/** A line of a released order. `deviations` are those in force on it. */
export const lineView = (
  line: OrderLineRow,
  judgement: { readonly judged: JudgedLine; readonly deviations: readonly DeviationRow[] },
  nameOf: NamesIn,
) => ({
  lineId: line.id,
  ...recipePartOf(line, nameOf),
  extraReasonCode: line.extraReasonCode,
  ...limitsView(judgement.judged),
  deviations: judgement.deviations.map(({ side, reason, createdBy, createdByName, createdAt }) => ({
    side,
    reason,
    by: { id: createdBy, name: createdByName },
    at: createdAt.toISOString(),
  })),
  dispensed: judgement.judged.dispensed,
  finished: finishOf(line),
});

/** The rounding difference and the line that took it. Null for a recipe by quantity, which has none. */
export function residueOf(lines: readonly OrderLineCopy[]) {
  for (const { lineNumber, residueValue, residueUnit } of lines) {
    if (residueValue !== null) {
      const quantity = { value: plainFigure(residueValue), unit: residueUnit };
      return { quantity, lineNo: lineNumber };
    }
  }
  return null;
}

/** An output with its figures, which are worked out from the movements or were stored at the close. */
export function outputView(
  output: OrderOutputCopy,
  figures: FinalFigures['outputs'],
  nameOf: NamesIn,
) {
  const { outputNumber, role } = output;
  const figure = figures.find((found) => found.outputNumber === outputNumber);
  if (figure === undefined) {
    throw new Error(`Output ${outputNumber} has no figures.`);
  }
  const { expected, reported, yield: outputYield } = figure;
  return {
    outputNo: outputNumber,
    role,
    ...nameOf(output),
    expected,
    reported,
    yield: outputYield,
  };
}

/** Each posting with the one that undid it. */
export const postingViews = (postings: readonly OrderPosting[]) =>
  postings.map((posting) => ({
    ...posting,
    reversedBy:
      postings.find(({ reversalOf }) => reversalOf === posting.movementId)?.movementId ?? null,
  }));

export const eventView = (event: StatusEventRow) => ({
  by: { id: event.createdBy, name: event.createdByName },
  at: event.createdAt.toISOString(),
  from: event.fromStatus,
  to: event.toStatus,
  reason: event.reason,
  reasonCode: event.reasonCode,
  movementId: event.movementId,
});
