import type {
  PublishRecipeVersionCommand,
  Recipe,
  RecipeListQuery,
  RecipePage,
  RecipeVersionStatusResult,
  RetireRecipeVersionCommand,
  SaveRecipeVersionCommand,
  SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** A command that was judged: done, or refused with the reason. */
export type ProductionWriteResult<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

/** The production screens talk to this port. The HTTP client and the sample store both fit. */
export interface ProductionApi {
  recipes(query: RecipeListQuery): Promise<RecipePage>;
  /** Null when there is no recipe with this id. */
  recipe(recipeId: string): Promise<Recipe | null>;
  saveRecipeVersion(
    command: SaveRecipeVersionCommand,
  ): Promise<ProductionWriteResult<SaveRecipeVersionResult>>;
  publishRecipeVersion(
    command: PublishRecipeVersionCommand,
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>>;
  retireRecipeVersion(
    command: RetireRecipeVersionCommand,
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>>;
}
