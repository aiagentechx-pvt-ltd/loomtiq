import { uuidv7 } from '@loomtiq/db';
import { FloorController } from '../../api/floor.controller';
import { productionOrderDispensing } from '../../infra/floor-schema';
import { productionOrderLine } from '../../infra/order-schema';
import type { ProductionPorts } from '../../index';
import { TODAY } from './inventory-fixture';
import { planner, releaseNewOrder, type Wired } from './order-command-fixture';
import { asPlanner } from './order-fixture';
import { catalogue, colleague, items, requestBy } from './recipe-command-fixture';
import { database } from './recipe-fixture';
import { putDown, trackByLot } from './stock-fixture';

/** What a person at the line may do. */
export const OPERATOR_KEYS = ['production.dispensing.save', 'inventory.production.save'];

export const operator = () => requestBy(colleague(), OPERATOR_KEYS);

export const floor = (ports: ProductionPorts) =>
  new FloorController({ db: database.app, catalogue, resolver: database.resolver, ports });

/** A report of output of an order. */
export const reportBody = (orderId: string, lines: readonly object[], change: object = {}) => ({
  commandId: uuidv7(),
  businessDate: TODAY,
  orderId,
  lines,
  ...change,
});

export const kilograms = (value: string) => ({ value, unit: 'KGM' });

export const storedLines = () =>
  asPlanner((tx) => tx.select().from(productionOrderLine).orderBy(productionOrderLine.lineNumber));

export const storedDispensings = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderDispensing).orderBy(productionOrderDispensing.id),
  );

/** Finishes every open line of an order: one person accepts that nothing more comes, and another finishes the line. */
export async function finishLines({ ports }: Wired, orderId: string): Promise<void> {
  const openLines = (await storedLines()).filter(
    (line) => line.orderId === orderId && line.finishedAt === null,
  );
  for (const { id: orderLineId, baseUnit } of openLines) {
    await floor(ports).acceptDeviation(planner(), {
      commandId: uuidv7(),
      orderLineId,
      limit: { side: 'lower', quantity: { value: '0', unit: baseUnit } },
      reason: 'Nothing more is weighed',
    });
    await floor(ports).finishLine(operator(), { commandId: uuidv7(), orderLineId });
  }
}

/** A released order whose lines are all finished, so only its output is missing. */
export async function releaseWithFinishedLines(wired: Wired) {
  const released = await releaseNewOrder(wired);
  await finishLines(wired, released.body.orderId);
  return released;
}

/** A released order whose first line asks for 600 kg of the binder, 594 to 606, and a lot of 700 kg at its place. */
export async function releaseWithStockAtTheLine(wired: Wired, stock: { status?: string } = {}) {
  await trackByLot(items.binder.id);
  const stockKeyId = await putDown(items.binder.id, wired.placeId, {
    value: '700',
    lot: { code: 'LOT-1' },
    ...stock,
  });
  const { body, request } = await releaseNewOrder(wired);
  const [binderLine, fillerLine] = await storedLines();
  if (binderLine === undefined || fillerLine === undefined) {
    throw new Error('the recipe has two lines');
  }
  const take = (value: string, change: object = {}) => ({
    commandId: uuidv7(),
    businessDate: TODAY,
    orderLineId: binderLine.id,
    stockKeyId,
    quantity: kilograms(value),
    ...change,
  });
  return { orderId: body.orderId, request, binderLine, fillerLine, stockKeyId, take };
}
