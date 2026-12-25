import type {
  PublishRecipeVersionCommand,
  Recipe,
  RecipeListQuery,
  RecipePage,
  RecipeRow,
  RecipeVersion,
  RecipeVersionStatusResult,
  RetireRecipeVersionCommand,
  SaveRecipeVersionCommand,
  SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';
import { newestVersionOf } from './newest-version';
import type { ProductionApi, ProductionWriteResult } from './production-api';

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
  constructor(private storedRecipes: readonly Recipe[] = []) {}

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

  /** Answers as if the version was saved. The recipes it shows stay as they are. */
  saveRecipeVersion({
    commandId,
    recipe,
  }: SaveRecipeVersionCommand): Promise<ProductionWriteResult<SaveRecipeVersionResult>> {
    const isNew = recipe.kind === 'new';
    const result = {
      commandId,
      recipeId: isNew ? crypto.randomUUID() : recipe.recipeId,
      recipeVersionId: crypto.randomUUID(),
      versionNumber: 1,
      version: 1,
    };
    return Promise.resolve({ ok: true, result });
  }

  publishRecipeVersion(command: PublishRecipeVersionCommand) {
    return this.changeStatus(command, 'published');
  }

  retireRecipeVersion(command: RetireRecipeVersionCommand) {
    return this.changeStatus(command, 'retired');
  }

  private changeStatus(
    { commandId, recipeVersionId, expectedVersion }: PublishRecipeVersionCommand,
    status: RecipeVersion['status'],
  ): Promise<ProductionWriteResult<RecipeVersionStatusResult>> {
    const version = expectedVersion + 1;
    this.storedRecipes = this.storedRecipes.map((recipe) => ({
      ...recipe,
      versions: recipe.versions.map((stored) =>
        stored.recipeVersionId === recipeVersionId ? { ...stored, status, version } : stored,
      ),
    }));
    return Promise.resolve({ ok: true, result: { commandId, recipeVersionId, status, version } });
  }
}
