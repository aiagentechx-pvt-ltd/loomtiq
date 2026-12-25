import { permissionKey } from '@loomtiq/auth';
import {
  publishRecipeVersionCommandSchema,
  recipeErrors,
  recipeVersionStatusResultSchema,
  type PublishRecipeVersionCommand,
  type RecipeVersionStatusResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { mayPublish } from '../domain';
import { recipeApprove } from '../domain/permissions';
import { moveVersion, takeVersionIn } from './change-version-status';
import { ProductionRefusal } from './refusal';

/** Opens a draft to orders. Older published versions stay open: an order names the one it uses. */
export const publishRecipeVersionCommand: CommandDefinition<
  PublishRecipeVersionCommand,
  RecipeVersionStatusResult
> = {
  module: 'production',
  name: 'publish_recipe_version',
  permission: { kind: 'catalogue', key: permissionKey(recipeApprove) },
  schema: publishRecipeVersionCommandSchema,
  commandId: (input) => input.commandId,
  resultSchema: recipeVersionStatusResultSchema,
  handle: async ({ tx, input, actor, stamp }) => {
    const { commandId } = input;
    const draft = await takeVersionIn(tx, input, {
      status: 'draft',
      otherwise: recipeErrors.versionNotDraft,
    });
    if (!mayPublish({ authorId: draft.createdBy }, actor.id)) {
      throw new ProductionRefusal(
        recipeErrors.publisherIsAuthor,
        'recipeVersionId',
        draft.createdByName,
      );
    }
    return moveVersion({ tx, stamp, commandId }, draft, 'published');
  },
};
