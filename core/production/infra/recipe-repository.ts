import { eq, max } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn, stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type { recipeVersionStatuses } from '@loomtiq/contracts';
import type { recipeBases } from '../domain/recipe';
import { recipe, recipeLine, recipeOutput, recipeVersion } from './schema';

const ONE_RECIPE_PER_OUTPUT = 'recipe_output_uk';

export type RecipeRow = typeof recipe.$inferSelect;
export type RecipeVersionRow = typeof recipeVersion.$inferSelect;
export type RecipeLineRow = typeof recipeLine.$inferSelect;
export type RecipeOutputRow = typeof recipeOutput.$inferSelect;

export type VersionStatus = (typeof recipeVersionStatuses)[number];

/** What the repository sets on a line or an output itself. */
type SetHere =
  | 'id'
  | 'tenantId'
  | 'createdBy'
  | 'createdAt'
  | 'updatedBy'
  | 'updatedAt'
  | 'version'
  | 'recipeVersionId'
  | 'basis';

/** What a version says, apart from its number and its status. */
export interface VersionContent {
  readonly basis: (typeof recipeBases)[number];
  readonly batchQuantity: string | null;
  readonly batchUnit: string;
  readonly lines: readonly Omit<RecipeLineRow, SetHere>[];
  readonly outputs: readonly Omit<RecipeOutputRow, SetHere>[];
}

export interface VersionParts {
  readonly lines: readonly RecipeLineRow[];
  readonly outputs: readonly RecipeOutputRow[];
}

/** Held until commit, so two saves of one recipe number their versions one after the other. */
export async function lockRecipe(tx: AppDatabase, recipeId: string): Promise<RecipeRow | null> {
  const rows = await tx.select().from(recipe).where(eq(recipe.id, recipeId)).for('update');
  return rows[0] ?? null;
}

export async function lockVersion(
  tx: AppDatabase,
  recipeVersionId: string,
): Promise<RecipeVersionRow | null> {
  const rows = await tx
    .select()
    .from(recipeVersion)
    .where(eq(recipeVersion.id, recipeVersionId))
    .for('update');
  return rows[0] ?? null;
}

/** `'recipe_exists'` when the item and variant has one already. */
export async function insertRecipe(
  tx: AppDatabase,
  input: Pick<RecipeRow, 'id' | 'outputItemId' | 'outputVariantId'> & { stamp: WriteStamp },
): Promise<'ok' | 'recipe_exists'> {
  const { stamp, ...values } = input;
  try {
    await tx.insert(recipe).values({ ...stampInsert({ ...stamp, version: 1 }), ...values });
    return 'ok';
  } catch (error) {
    if (isUniqueViolationOn(error, ONE_RECIPE_PER_OUTPUT)) {
      return 'recipe_exists';
    }
    throw error;
  }
}

/** The caller holds the recipe's lock, or made the recipe in this transaction. */
export async function nextVersionNumber(tx: AppDatabase, recipeId: string): Promise<number> {
  const [found] = await tx
    .select({ highest: max(recipeVersion.versionNumber) })
    .from(recipeVersion)
    .where(eq(recipeVersion.recipeId, recipeId));
  return (found?.highest ?? 0) + 1;
}

async function insertParts(
  tx: AppDatabase,
  owner: { recipeVersionId: string; content: VersionContent; stamp: WriteStamp },
): Promise<VersionParts> {
  const { recipeVersionId, content, stamp } = owner;
  const ofVersion = () => ({
    ...stampInsert({ ...stamp, version: 1 }),
    id: uuidv7(),
    recipeVersionId,
    basis: content.basis,
  });
  const lines = content.lines.map((line) => ({ ...line, ...ofVersion() }));
  const outputs = content.outputs.map((output) => ({ ...output, ...ofVersion() }));
  await tx.insert(recipeLine).values(lines);
  await tx.insert(recipeOutput).values(outputs);
  return { lines, outputs };
}

const batchOf = ({ basis, batchQuantity, batchUnit }: VersionContent) => ({
  basis,
  batchQuantity,
  batchUnit,
});

/** A new draft at version 1. */
export async function insertDraft(
  tx: AppDatabase,
  draft: Pick<RecipeVersionRow, 'id' | 'recipeId' | 'versionNumber' | 'createdByName'> & {
    content: VersionContent;
    stamp: WriteStamp;
  },
): Promise<VersionParts> {
  const { content, stamp, ...values } = draft;
  await tx.insert(recipeVersion).values({
    ...stampInsert({ ...stamp, version: 1 }),
    ...values,
    ...batchOf(content),
    status: 'draft',
  });
  return insertParts(tx, { recipeVersionId: draft.id, content, stamp });
}

/**
 * Replaces what a draft says, and gives back the lines and outputs it had and has. `'refused'`, with
 * nothing changed, when the version is not a draft any more or was saved since it was read: a
 * published or retired version keeps its lines and outputs for good (ADR-0039 D2).
 */
export async function overwriteDraft(
  tx: AppDatabase,
  draft: { id: string; readVersion: number; content: VersionContent; stamp: WriteStamp },
): Promise<{ dropped: VersionParts; written: VersionParts } | 'refused'> {
  const { id, readVersion, content, stamp } = draft;
  const current = await lockVersion(tx, id);
  if (current?.status !== 'draft' || current.version !== readVersion) {
    return 'refused';
  }
  // Lines and outputs point at the basis of their version, so they go before it can change.
  const lines = await tx.delete(recipeLine).where(eq(recipeLine.recipeVersionId, id)).returning();
  const outputs = await tx
    .delete(recipeOutput)
    .where(eq(recipeOutput.recipeVersionId, id))
    .returning();
  await tx
    .update(recipeVersion)
    .set({ ...batchOf(content), ...stampUpdate({ ...stamp, version: readVersion + 1 }) })
    .where(eq(recipeVersion.id, id));
  const written = await insertParts(tx, { recipeVersionId: id, content, stamp });
  return { dropped: { lines, outputs }, written };
}

/** Changes the status alone. The caller holds the version's lock and has checked the step. */
export async function setVersionStatus(
  tx: AppDatabase,
  { id, status, stamp }: { id: string; status: VersionStatus; stamp: WriteStamp },
): Promise<void> {
  await tx
    .update(recipeVersion)
    .set({ status, ...stampUpdate(stamp) })
    .where(eq(recipeVersion.id, id));
}
