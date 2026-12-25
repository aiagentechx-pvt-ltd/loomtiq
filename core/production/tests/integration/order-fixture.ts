import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import { productionOrder, productionOrderLine } from '../../infra/order-schema';
import { insertVersion, stampOf } from './recipe-fixture';

export function branchOf(tenant: SeededTenant): string {
  const branch = tenant.branches[0];
  if (!branch) {
    throw new Error(`tenant ${tenant.id} has no branch`);
  }
  return branch.id;
}

export type NewOrder = Partial<typeof productionOrder.$inferInsert>;
export type NewOrderLine = Partial<typeof productionOrderLine.$inferInsert> & { orderId: string };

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
