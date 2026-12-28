import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import { reportedOf, yieldOf, type FinalFigures, type PostedMovement } from '../domain';
import type { OrderOutputCopy, OrderOutputRow } from '../infra/order-repository';
import { packingUseFromMovements, type PostedOrder } from './packing-use';
import { plainFigure } from './plain-figure';
import type { ProductionPorts } from './ports';

/** What was expected and reported of each output, with its yield. */
export const outputFiguresOf = (
  outputs: readonly OrderOutputCopy[],
  movements: readonly PostedMovement[],
): FinalFigures['outputs'] =>
  outputs.map((output) => {
    const { outputNumber, expectedValue, expectedUnit } = output;
    const expected = { value: plainFigure(expectedValue), unit: expectedUnit };
    const reported = reportedOf(movements, output, expectedUnit);
    return { outputNumber, expected, reported, yield: yieldOf(reported, expected) };
  });

/** The main output of an order, and whether any of it was reported and not reversed since. */
export function mainOutputOf({ order, outputs, movements }: PostedOrder): {
  readonly main: OrderOutputRow;
  readonly isReported: boolean;
} {
  const main = outputs.find(({ role }) => role === 'main');
  if (main === undefined) {
    throw new Error(`Order ${order.id} has no main output.`);
  }
  const reported = reportedOf(movements, main, main.expectedUnit);
  return { main, isReported: !parseDecimal(reported.value).isZero() };
}

/** Yield for each output and the loss for each lot that was packed, over all that was posted for the order and still counts. */
export async function figuresOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  posted: PostedOrder,
): Promise<FinalFigures> {
  return {
    outputs: outputFiguresOf(posted.outputs, posted.movements),
    packingUse: await packingUseFromMovements(tx, ports, posted),
  };
}
