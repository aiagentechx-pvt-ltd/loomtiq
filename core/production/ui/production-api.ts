import type { Recipe, RecipeListQuery, RecipePage } from '@loomtiq/contracts';

/** The production screens talk to this port. The HTTP client and the sample store both fit. */
export interface ProductionApi {
  recipes(query: RecipeListQuery): Promise<RecipePage>;
  /** Null when there is no recipe with this id. */
  recipe(recipeId: string): Promise<Recipe | null>;
}
