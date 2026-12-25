import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import { productionOrderDeviation, productionOrderDispensing } from '../../infra/floor-schema';
import { branchOf, insertOrder, insertOrderLine } from './order-fixture';
import { stampOf } from './recipe-fixture';

type LineOfOrder = { orderId: string; orderLineId: string };

export type NewDispensing = Partial<typeof productionOrderDispensing.$inferInsert> & LineOfOrder;
export type NewDeviation = Partial<typeof productionOrderDeviation.$inferInsert> & LineOfOrder;

/** The one line of a new order. */
export async function insertLineOfNewOrder(
  tx: AppDatabase,
  tenant: SeededTenant,
): Promise<LineOfOrder> {
  const orderId = await insertOrder(tx, tenant);
  return { orderId, orderLineId: await insertOrderLine(tx, tenant, { orderId }) };
}

/** 10 KGM of a stock key and a movement of its own, unless the test names more. */
export async function insertDispensing(
  tx: AppDatabase,
  tenant: SeededTenant,
  dispensing: NewDispensing,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrderDispensing).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    stockKeyId: uuidv7(),
    quantityValue: '10',
    quantityUnit: 'KGM',
    movementId: uuidv7(),
    createdByName: 'Operator A',
    ...dispensing,
  });
  return id;
}

/** The first new upper limit of 38.2 KGM, unless the test names more. */
export async function insertDeviation(
  tx: AppDatabase,
  tenant: SeededTenant,
  deviation: NewDeviation,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(productionOrderDeviation).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    side: 'upper',
    deviationNumber: 1,
    limitValue: '38.2',
    limitUnit: 'KGM',
    reason: 'The lot is weaker than usual',
    createdByName: 'Approver A',
    ...deviation,
  });
  return id;
}
