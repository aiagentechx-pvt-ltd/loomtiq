import { useState } from 'react';
import {
  saveRecipeVersionCommandSchema,
  type Recipe,
  type RecipeVersion,
  type SaveRecipeVersionCommand,
} from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ProductionApi } from './production-api';
import { commandBody, type RecipeDraft } from './recipe-draft';
import {
  noProblems,
  problemsOfDraft,
  problemsOfRefusal,
  type RecipeProblems,
} from './recipe-problems';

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

/** The one save of the form. A lost answer is sent again with the same id and body. */
export function useSaveRecipe({ api, startsFrom, onSaved }: SaveRecipeOptions) {
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<SaveRecipeVersionCommand>();
  const [problems, setProblems] = useState<RecipeProblems>(noProblems);
  const [isBusy, setIsBusy] = useState(false);

  function commandOf(draft: RecipeDraft): SaveRecipeVersionCommand | null {
    const body = commandBody(draft, savedRecipe(draft, startsFrom));
    const commandId = ids.commandIdFor(JSON.stringify(body));
    const parsed = saveRecipeVersionCommandSchema.safeParse({ commandId, ...body });
    setProblems(parsed.success ? noProblems : problemsOfDraft(parsed.error, t));
    return parsed.success ? parsed.data : null;
  }

  async function save(draft: RecipeDraft) {
    const command = held ?? commandOf(draft);
    if (command === null || isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.saveRecipeVersion(sent));
      ids.finish();
      if (outcome.ok) {
        onSaved(outcome.result.recipeId);
      } else {
        setProblems(problemsOfRefusal(outcome.failure, t));
      }
    } catch (error) {
      setProblems({ places: {}, summary: notJudgedWords(error) });
    } finally {
      setIsBusy(false);
    }
  }

  return { save, problems, isBusy, isLocked: isBusy || held !== null };
}
