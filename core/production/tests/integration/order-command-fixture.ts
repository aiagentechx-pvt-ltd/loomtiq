import { asc } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { productionOrder, productionOrderStatusEvent } from '../../infra/order-schema';
import type { Quantity } from '@loomtiq/quantity';
import { INVENTORY_KEYS, storedRequests, type wiredToInventory } from './inventory-fixture';
import { asPlanner } from './order-fixture';
import {
  ALL_KEYS,
  author,
  colleague,
  items,
  orders,
  recipes,
  requestBy,
  saveBody,
} from './recipe-command-fixture';

export type Wired = Awaited<ReturnType<typeof wiredToInventory>>;

/** Someone with every right of production and of inventory. */
export const planner = () => requestBy(author(), [...ALL_KEYS, ...INVENTORY_KEYS]);

export const tolerance = { underPercent: '1', overPercent: '1' };

/** A recipe version written by one person and published by another. */
export async function publish(change: object = {}) {
  const { data: draft } = await recipes().saveVersion(requestBy(author()), saveBody(change));
  const { recipeId, recipeVersionId, version: expectedVersion } = draft;
  await recipes().publishVersion(requestBy(colleague()), {
    commandId: uuidv7(),
    recipeVersionId,
    expectedVersion,
  });
  return { recipeId, recipeVersionId };
}

/** The body of a step of an order. */
export const nextStep = (orderId: string, expectedVersion: number) => ({
  commandId: uuidv7(),
  orderId,
  expectedVersion,
});

/** A draft of 1,000 kilograms, and the body of its next step. */
export async function saveDraft(
  { placeId, ports }: Wired,
  content: {
    recipeVersionId: string;
    variantId?: string | null;
    packedOutputs?: readonly object[];
    quantity?: Quantity;
    neededBy?: string;
  },
) {
  const { data: draft } = await orders(ports).save(planner(), {
    commandId: uuidv7(),
    itemId: items.made.id,
    quantity: { value: '1000', unit: 'KGM' },
    productionPlaceId: placeId,
    neededBy: '2027-01-15',
    ...content,
  });
  return nextStep(draft.orderId, draft.version);
}

/** A released order of 1,000 kilograms, the body of its next step, and its material request. */
export async function releaseNewOrder(wired: Wired) {
  const { recipeVersionId } = await publish();
  const draft = await saveDraft(wired, { recipeVersionId });
  const { data: released } = await orders(wired.ports).release(planner(), draft);
  const requests = await storedRequests();
  const request = requests.find(({ materialRequestId: id }) => id === released.materialRequestId);
  if (request === undefined) {
    throw new Error('the release raised no request');
  }
  return { body: nextStep(released.orderId, released.version), request };
}

export const storedOrders = () =>
  asPlanner((tx) => tx.select().from(productionOrder).orderBy(asc(productionOrder.id)));

export const storedEvents = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderStatusEvent).orderBy(asc(productionOrderStatusEvent.id)),
  );
