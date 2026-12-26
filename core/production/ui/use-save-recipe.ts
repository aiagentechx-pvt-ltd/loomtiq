import {
  saveRecipeVersionCommandSchema,
  type Recipe,
  type RecipeVersion,
  type SaveRecipeVersionCommand,
} from '@loomtiq/contracts';
import type { ProductionApi } from './production-api';
import { commandBody, type RecipeDraft } from './recipe-draft';
import { recipeProblems } from './recipe-problems';
import { useFormCommand } from './use-form-command';

/** The version a form starts from. */
export interface StartingVersion {
  recipe: Recipe;
  version: RecipeVersion;
  /** Whether the save writes this version over. Only its author may, while it is a draft. */
  overwrites: boolean;
}

export interface SaveRecipeOptions {
  api: Pick<ProductionApi, 'saveRecipeVersion'>;
  /** Null for the first version of a new recipe. */
  startsFrom: StartingVersion | null;
  onSaved: (recipeId: string) => void;
}

/** What is saved: a new recipe, the next version of one, or a draft written over. */
function savedRecipe(
  { outputItem, outputVariantId }: RecipeDraft,
  startsFrom: StartingVersion | null,
): SaveRecipeVersionCommand['recipe'] {
  if (startsFrom === null) {
    return {
      kind: 'new',
      outputItemId: outputItem?.id ?? '',
      outputVariantId: outputVariantId === '' ? null : outputVariantId,
    };
  }
  const { recipe, version, overwrites } = startsFrom;
  return {
    kind: 'existing',
    recipeId: recipe.recipeId,
    draft: overwrites
      ? { recipeVersionId: version.recipeVersionId, expectedVersion: version.version }
      : null,
  };
}

/** The save of the form. */
export function useSaveRecipe({ api, startsFrom, onSaved }: SaveRecipeOptions, draft: RecipeDraft) {
  const { save, ...state } = useFormCommand({
    schema: saveRecipeVersionCommandSchema,
    send: (command: SaveRecipeVersionCommand) => api.saveRecipeVersion(command),
    onDone: ({ recipeId }) => {
      onSaved(recipeId);
    },
    problemReader: recipeProblems,
    rowKeys: [...draft.lines, ...draft.outputs].map(({ key }) => key),
  });
  return {
    ...state,
    save: () => {
      save(commandBody(draft, savedRecipe(draft, startsFrom)));
    },
  };
}
