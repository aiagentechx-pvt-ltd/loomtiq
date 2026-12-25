import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { recipe, recipeLine, recipeOutput, recipeVersion } from '../../infra/schema';

export const database = useTestDatabase();

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function otherTenant(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs two tenants');
  }
  return tenant;
}

export function stampOf(tenant: SeededTenant) {
  return stampInsert({
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: new Date(),
    version: 1,
  });
}

/** A recipe for an item of its own, unless the test names it. */
export async function insertRecipe(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: Partial<typeof recipe.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(recipe).values({ ...stampOf(tenant), id, outputItemId: uuidv7(), ...overrides });
  return id;
}

export type NewVersion = Partial<typeof recipeVersion.$inferInsert>;
export type NewLine = Partial<typeof recipeLine.$inferInsert> & { recipeVersionId: string };
export type NewOutput = Partial<typeof recipeOutput.$inferInsert> & { recipeVersionId: string };

/** The first draft by percentage of a new recipe, unless the test names more. */
export async function insertVersion(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewVersion = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(recipeVersion).values({
    ...stampOf(tenant),
    id,
    recipeId: overrides.recipeId ?? (await insertRecipe(tx, tenant)),
    versionNumber: 1,
    basis: 'by_percentage',
    status: 'draft',
    batchUnit: 'KGM',
    createdByName: 'Author A',
    ...overrides,
  });
  return id;
}

/** Line 1 of a version by percentage, at 100 percent, unless the test names more. */
export async function insertLine(
  tx: AppDatabase,
  tenant: SeededTenant,
  line: NewLine,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(recipeLine).values({
    ...stampOf(tenant),
    id,
    basis: 'by_percentage',
    lineNumber: 1,
    itemId: uuidv7(),
    percentage: '100',
    underPercent: '0',
    overPercent: '0',
    ...line,
  });
  return id;
}

/** The main output of a version by percentage, the whole batch, unless the test names more. */
export async function insertOutput(
  tx: AppDatabase,
  tenant: SeededTenant,
  output: NewOutput,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(recipeOutput).values({
    ...stampOf(tenant),
    id,
    basis: 'by_percentage',
    outputNumber: 1,
    role: 'main',
    itemId: uuidv7(),
    expectedPercent: '100',
    ...output,
  });
  return id;
}
