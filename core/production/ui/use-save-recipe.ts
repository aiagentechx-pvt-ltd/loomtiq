import { useState } from 'react';
import {
  saveRecipeVersionCommandSchema,
  type Recipe,
  type RecipeVersion,
  type SaveRecipeVersionCommand,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { ProductionApi } from './production-api';
import { commandBody, type RecipeDraft } from './recipe-draft';
import {
  noProblems,
  problemsOfDraft,
  problemsOfRefusal,
  type RecipeProblems,
} from './recipe-problems';
import { useProductionCommand } from './use-production-command';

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

/** The save of the form, with what is wrong with the last try. */
export function useSaveRecipe({ api, startsFrom, onSaved }: SaveRecipeOptions) {
  const t = useMessages();
  const [problems, setProblems] = useState<RecipeProblems>(noProblems);
  const { run, isBusy, isLocked } = useProductionCommand({
    schema: saveRecipeVersionCommandSchema,
    send: (command: SaveRecipeVersionCommand) => api.saveRecipeVersion(command),
    onDone: ({ recipeId }) => {
      onSaved(recipeId);
    },
    onInvalid: (error) => {
      setProblems(problemsOfDraft(error, t));
    },
    onRefused: (failure) => {
      setProblems(problemsOfRefusal(failure, t));
    },
    onNotJudged: (words) => {
      setProblems({ places: {}, summary: words });
    },
  });

  function save(draft: RecipeDraft) {
    setProblems(noProblems);
    void run(commandBody(draft, savedRecipe(draft, startsFrom)));
  }

  return { save, problems, isBusy, isLocked };
}
