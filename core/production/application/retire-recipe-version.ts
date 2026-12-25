import { permissionKey } from '@loomtiq/auth';
import {
  recipeErrors,
  recipeVersionStatusResultSchema,
  retireRecipeVersionCommandSchema,
  type RecipeVersionStatusResult,
  type RetireRecipeVersionCommand,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { recipeApprove } from '../domain/permissions';
import { moveVersion, takeVersionIn } from './change-version-status';

/** Closes a version to new orders, for good. Orders made from it keep it. */
export const retireRecipeVersionCommand: CommandDefinition<
  RetireRecipeVersionCommand,
  RecipeVersionStatusResult
> = {
  module: 'production',
  name: 'retire_recipe_version',
  permission: { kind: 'catalogue', key: permissionKey(recipeApprove) },
  schema: retireRecipeVersionCommandSchema,
  commandId: (input) => input.commandId,
  resultSchema: recipeVersionStatusResultSchema,
  handle: async ({ tx, input, stamp }) => {
    const { commandId } = input;
    const published = await takeVersionIn(tx, input, {
      status: 'published',
      otherwise: recipeErrors.versionNotPublished,
    });
    return moveVersion({ tx, stamp, commandId }, published, 'retired');
  },
};
