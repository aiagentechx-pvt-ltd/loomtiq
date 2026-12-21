import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { dispatch, dispatchLine } from '../../infra/schema';

export const database = useTestDatabase();

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function branchOf(tenant: SeededTenant): string {
  const branch = tenant.branches[0];
  if (!branch) {
    throw new Error(`tenant ${tenant.id} has no branch`);
  }
  return branch.id;
}

let sequence = 0;

function stampOf(tenant: SeededTenant) {
  return stampInsert({
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: new Date(),
    version: 1,
  });
}

export type NewDispatch = Partial<typeof dispatch.$inferInsert>;
export type NewDispatchLine = Partial<typeof dispatchLine.$inferInsert>;

/** A ready dispatch with its own number, pass number and pass code, unless the test names them. */
export async function insertDispatch(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewDispatch = {},
): Promise<string> {
  sequence += 1;
  const id = uuidv7();
  await tx.insert(dispatch).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    number: `DSP-${String(sequence).padStart(5, '0')}`,
    status: 'ready',
    businessDate: '2026-12-21',
    customerName: 'Customer A',
    customerReference: 'ORD-0001',
    vehicleRef: 'TRK-4471',
    driverName: 'Driver A',
    passNumber: `GP-${String(sequence).padStart(5, '0')}`,
    passCode: `dp-${randomUUID()}`,
    ...overrides,
  });
  return id;
}

/** A loose line of `item_a` in unit H87; the stock key is new each time unless the test names it. */
export async function insertLine(
  tx: AppDatabase,
  tenant: SeededTenant,
  line: NewDispatchLine & { dispatchId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(dispatchLine).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    lineNumber: 1,
    stockKeyId: uuidv7(),
    itemId: uuidv7(),
    placeId: uuidv7(),
    itemCode: 'item_a',
    itemName: 'Item A',
    placeCode: 'FG-01',
    quantityValue: '1',
    quantityUnit: 'H87',
    ...line,
  });
  return id;
}

export async function readLines(tx: AppDatabase, dispatchId: string) {
  return tx.select().from(dispatchLine).where(eq(dispatchLine.dispatchId, dispatchId));
}
