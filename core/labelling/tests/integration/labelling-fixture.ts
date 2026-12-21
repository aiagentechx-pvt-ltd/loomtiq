import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { printer, printJob, printJobLabel, printJobOutcome } from '../../infra/schema';

export const database = useTestDatabase();

/** The first seeded tenant: the one a test works in. */
export function home(): SeededTenant {
  const [first] = database.fixture.tenants;
  if (!first) {
    throw new Error('the fixture needs a tenant');
  }
  return first;
}

export function branchOf(tenant: SeededTenant): string {
  const [first] = tenant.branches;
  if (!first) {
    throw new Error(`tenant ${tenant.id} has no branch`);
  }
  return first.id;
}

let printerCount = 0;

/** Standard columns of a new row written by the tenant's corporate user. */
function stampOf(tenant: SeededTenant) {
  return stampInsert({
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: new Date(),
    version: 1,
  });
}

export type NewPrinter = Partial<typeof printer.$inferInsert>;
export type NewPrintJob = Partial<typeof printJob.$inferInsert>;

/** An active 203 dpi printer of 100 x 150 mm in the tenant's first branch, with its own name and address. */
export async function insertPrinter(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewPrinter = {},
): Promise<string> {
  printerCount += 1;
  const id = uuidv7();
  await tx.insert(printer).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    name: `Dock printer ${printerCount}`,
    host: `192.168.1.${printerCount % 250}`,
    dpi: 203,
    labelWidthMm: 100,
    labelHeightMm: 150,
    ...overrides,
  });
  return id;
}

/** A first print of unit labels on a new printer, unless the test names the printer. */
export async function insertJob(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewPrintJob = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(printJob).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    commandId: uuidv7(),
    kind: 'unit_face',
    printerId: overrides.printerId ?? (await insertPrinter(tx, tenant)),
    copies: 1,
    ...overrides,
  });
  return id;
}

export async function insertLabel(
  tx: AppDatabase,
  tenant: SeededTenant,
  label: Partial<typeof printJobLabel.$inferInsert> & { jobId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(printJobLabel).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    subjectKind: 'handling_unit',
    subjectId: uuidv7(),
    subjectCode: 'HU0001',
    ...label,
  });
  return id;
}

export async function insertOutcome(
  tx: AppDatabase,
  tenant: SeededTenant,
  jobId: string,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(printJobOutcome).values({
    ...stampOf(tenant),
    id,
    branchId: branchOf(tenant),
    jobId,
    outcome: 'sent',
    attemptedAt: new Date('2026-12-22T08:00:00Z'),
  });
  return id;
}
