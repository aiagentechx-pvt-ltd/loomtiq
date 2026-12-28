import type { Recipe, RecipeVersion } from '@loomtiq/contracts';

/** The first one: the contract gives the versions newest first. */
export function newestVersionOf(recipe: Recipe): RecipeVersion {
  const [newest] = recipe.versions;
  if (newest === undefined) {
    throw new Error(`Recipe ${recipe.recipeId} has no version.`);
  }
  return newest;
}
