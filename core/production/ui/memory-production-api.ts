import type { Recipe, RecipeListQuery, RecipePage, RecipeRow } from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';
import { newestVersionOf } from './newest-version';
import type { ProductionApi } from './production-api';

function rowOf(recipe: Recipe): RecipeRow {
  const { recipeId, outputItem, outputVariant, versions } = recipe;
  const { recipeVersionId, versionNumber, status } = newestVersionOf(recipe);
  const published = versions.find((version) => version.status === 'published');
  return {
    recipeId,
    outputItem,
    outputVariant,
    newestVersion: { recipeVersionId, versionNumber, status },
    publishedVersion:
      published === undefined
        ? null
        : { recipeVersionId: published.recipeVersionId, versionNumber: published.versionNumber },
  };
}

/** In-memory production API for the stories and the specs. */
export class MemoryProductionApi implements ProductionApi {
  constructor(private readonly storedRecipes: readonly Recipe[] = []) {}

  recipes({ outputItemId, status, pageToken, pageSize }: RecipeListQuery): Promise<RecipePage> {
    const rows = this.storedRecipes
      .filter((recipe) => outputItemId === undefined || recipe.outputItem.id === outputItemId)
      .filter(
        ({ versions }) =>
          status === undefined || versions.some((version) => version.status === status),
      )
      .map(rowOf);
    return Promise.resolve(memoryPage(rows, pageToken, pageSize));
  }

  recipe(recipeId: string): Promise<Recipe | null> {
    return Promise.resolve(
      this.storedRecipes.find((recipe) => recipe.recipeId === recipeId) ?? null,
    );
  }
}
