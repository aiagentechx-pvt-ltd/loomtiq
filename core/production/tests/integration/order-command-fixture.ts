import { asc } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { productionOrder, productionOrderStatusEvent } from '../../infra/order-schema';
import { INVENTORY_KEYS, type wiredToInventory } from './inventory-fixture';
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

type Wired = Awaited<ReturnType<typeof wiredToInventory>>;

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

/** A draft of 1,000 kilograms, and the body of its next step. */
export async function saveDraft(
  { placeId, ports }: Wired,
  content: { recipeVersionId: string } & object,
) {
  const { data: draft } = await orders(ports).save(planner(), {
    commandId: uuidv7(),
    itemId: items.made.id,
    quantity: { value: '1000', unit: 'KGM' },
    productionPlaceId: placeId,
    neededBy: '2027-01-15',
    ...content,
  });
  return { commandId: uuidv7(), orderId: draft.orderId, expectedVersion: draft.version };
}

export const storedOrders = () =>
  asPlanner((tx) => tx.select().from(productionOrder).orderBy(asc(productionOrder.id)));

export const storedEvents = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderStatusEvent).orderBy(asc(productionOrderStatusEvent.id)),
  );
