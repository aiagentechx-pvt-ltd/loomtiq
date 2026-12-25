import type { SQL } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededTenant } from '@loomtiq/testing';
import type { FinalFigures } from '../../domain/final-figures';
import {
  productionOrder,
  productionOrderLine,
  productionOrderOutput,
  productionOrderStatusEvent,
} from '../../infra/order-schema';
import { database, home, insertVersion, stampOf } from './recipe-fixture';

export function branchOf(tenant: SeededTenant): string {
  const branch = tenant.branches[0];
  if (!branch) {
    throw new Error(`tenant ${tenant.id} has no branch`);
  }
  return branch.id;
}

export const asPlanner = <Result>(run: (tx: AppDatabase) => Promise<Result>) =>
  asUser(database, home().users.corporate, run);

export type NewOrder = Partial<typeof productionOrder.$inferInsert>;
export type NewOrderLine = Partial<typeof productionOrderLine.$inferInsert> & { orderId: string };

export type NewOrderOutput = Partial<typeof productionOrderOutput.$inferInsert> & {
  orderId: string;
};
export type NewStatusEvent = Partial<
  Omit<typeof productionOrderStatusEvent.$inferInsert, 'finalFigures'>
> & {
  orderId: string;
  /** SQL for a value the type does not allow, so that a test can offer it to the database. */
  finalFigures?: FinalFigures | SQL | null;
};

/** A draft of 1,000 KGM from a recipe version of its own, unless the test names more. */
export async function insertOrder(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewOrder = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrder).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    status: 'draft',
    itemId: uuidv7(),
    quantityValue: '1000',
    quantityUnit: 'KGM',
    productionPlaceId: uuidv7(),
    neededBy: '2026-12-30',
    recipeVersionId: overrides.recipeVersionId ?? (await insertVersion(tx, tenant)),
    ...overrides,
  });
  return id;
}

/** Line 1 of an order, 400 KGM, unless the test names more. */
export async function insertOrderLine(
  tx: AppDatabase,
  tenant: SeededTenant,
  line: NewOrderLine,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrderLine).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    lineNumber: 1,
    itemId: uuidv7(),
    exactValue: '400',
    exactUnit: 'KGM',
    roundedValue: '400',
    baseUnit: 'KGM',
    underPercent: '1',
    overPercent: '1',
    ...line,
  });
  return id;
}

/** The main output of an order, 1,000 KGM, unless the test names more. */
export async function insertOrderOutput(
  tx: AppDatabase,
  tenant: SeededTenant,
  output: NewOrderOutput,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrderOutput).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    outputNumber: 1,
    role: 'main',
    itemId: uuidv7(),
    expectedValue: '1000',
    expectedUnit: 'KGM',
    ...output,
  });
  return id;
}

/** The first event of an order, unless the test names another. */
export async function insertStatusEvent(
  tx: AppDatabase,
  tenant: SeededTenant,
  event: NewStatusEvent,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrderStatusEvent).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    toStatus: 'draft',
    reason: 'saved',
    createdByName: 'Planner A',
    ...event,
  });
  return id;
}
