import { and, asc, desc, eq, exists, inArray, lt } from 'drizzle-orm';
import type { RecipeListQuery } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  RecipeRow,
  RecipeVersionRow,
  VersionParts,
  VersionStatus,
} from './recipe-repository';
import { recipe, recipeLine, recipeOutput, recipeVersion } from './schema';

/** The newest recipes first: ids are in the order of time. `olderThan` is where the last page ended. */
export function pageRecipes(
  tx: AppDatabase,
  ask: Pick<RecipeListQuery, 'outputItemId' | 'status'> & {
    readonly olderThan: string | undefined;
    readonly limit: number;
  },
): Promise<RecipeRow[]> {
  const { outputItemId, status, olderThan, limit } = ask;
  const inStatus = (wanted: VersionStatus) =>
    tx
      .select({ id: recipeVersion.id })
      .from(recipeVersion)
      .where(and(eq(recipeVersion.recipeId, recipe.id), eq(recipeVersion.status, wanted)));
  return tx
    .select()
    .from(recipe)
    .where(
      and(
        outputItemId === undefined ? undefined : eq(recipe.outputItemId, outputItemId),
        status === undefined ? undefined : exists(inStatus(status)),
        olderThan === undefined ? undefined : lt(recipe.id, olderThan),
      ),
    )
    .orderBy(desc(recipe.id))
    .limit(limit);
}

/** The newest version of each recipe, of one status when it is given, by recipe id. */
export async function newestVersions(
  tx: AppDatabase,
  recipeIds: readonly string[],
  status?: VersionStatus,
): Promise<ReadonlyMap<string, RecipeVersionRow>> {
  if (recipeIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .selectDistinctOn([recipeVersion.recipeId])
    .from(recipeVersion)
    .where(
      and(
        inArray(recipeVersion.recipeId, [...recipeIds]),
        status === undefined ? undefined : eq(recipeVersion.status, status),
      ),
    )
    .orderBy(asc(recipeVersion.recipeId), desc(recipeVersion.versionNumber));
  return new Map(rows.map((row) => [row.recipeId, row]));
}

/** Holds off a save until the read ends, so a draft and its lines are read as one save left them. */
export async function holdRecipe(tx: AppDatabase, recipeId: string): Promise<RecipeRow | null> {
  const [found] = await tx.select().from(recipe).where(eq(recipe.id, recipeId)).for('share');
  return found ?? null;
}

/** Every version of a recipe, the newest first. */
export function versionsOf(tx: AppDatabase, recipeId: string): Promise<RecipeVersionRow[]> {
  return tx
    .select()
    .from(recipeVersion)
    .where(eq(recipeVersion.recipeId, recipeId))
    .orderBy(desc(recipeVersion.versionNumber));
}

/** The outputs of all the versions named, in the order they were written. */
export function outputsOf(
  tx: AppDatabase,
  versionIds: readonly string[],
): Promise<RecipeOutputRow[]> {
  return tx
    .select()
    .from(recipeOutput)
    .where(inArray(recipeOutput.recipeVersionId, [...versionIds]))
    .orderBy(asc(recipeOutput.outputNumber));
}

/** The lines and outputs of all the versions named, in the order they were written. */
export async function partsOf(
  tx: AppDatabase,
  versionIds: readonly string[],
): Promise<VersionParts> {
  const lines: RecipeLineRow[] = await tx
    .select()
    .from(recipeLine)
    .where(inArray(recipeLine.recipeVersionId, [...versionIds]))
    .orderBy(asc(recipeLine.lineNumber));
  return { lines, outputs: await outputsOf(tx, versionIds) };
}

/** A version with its recipe. It keeps its status until commit: nobody can retire it meanwhile. */
export async function holdVersionWithRecipe(
  tx: AppDatabase,
  recipeVersionId: string,
): Promise<{ version: RecipeVersionRow; recipe: RecipeRow } | null> {
  const [version] = await tx
    .select()
    .from(recipeVersion)
    .where(eq(recipeVersion.id, recipeVersionId))
    .for('share');
  if (version === undefined) {
    return null;
  }
  const [ofVersion] = await tx.select().from(recipe).where(eq(recipe.id, version.recipeId));
  return ofVersion ? { version, recipe: ofVersion } : null;
}

/**
 * The published versions by quantity that make any of these items, each with its recipe, the newest
 * first. Their status is kept until commit.
 */
export async function holdPublishedByQuantity(
  tx: AppDatabase,
  made: readonly { readonly itemId: string }[],
): Promise<{ version: RecipeVersionRow; recipe: RecipeRow }[]> {
  if (made.length === 0) {
    return [];
  }
  const itemIds = made.map(({ itemId }) => itemId);
  const recipes = await tx.select().from(recipe).where(inArray(recipe.outputItemId, itemIds));
  const byId = new Map(recipes.map((row) => [row.id, row]));
  const versions = await tx
    .select()
    .from(recipeVersion)
    .where(
      and(
        inArray(recipeVersion.recipeId, [...byId.keys()]),
        eq(recipeVersion.status, 'published'),
        eq(recipeVersion.basis, 'by_quantity'),
      ),
    )
    .orderBy(desc(recipeVersion.versionNumber), asc(recipeVersion.id))
    .for('share');
  return versions.flatMap((version) => {
    const ofVersion = byId.get(version.recipeId);
    return ofVersion ? [{ version, recipe: ofVersion }] : [];
  });
}
