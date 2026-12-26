import {
  publishRecipeVersionCommandSchema,
  retireRecipeVersionCommandSchema,
  type PublishRecipeVersionCommand,
  type RecipeVersion,
} from '@loomtiq/contracts';
import { CommandDialog } from './command-dialog';
import type { ProductionApi } from './production-api';

export type VersionStep = 'publish' | 'retire';

export interface PublishDialogProps {
  api: Pick<ProductionApi, 'publishRecipeVersion' | 'retireRecipeVersion'>;
  step: VersionStep;
  version: RecipeVersion;
  /** The version changed, here or by someone else, so the recipe is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks before a version is opened to orders, or closed to new ones. */
export function PublishDialog({ api, step, version, onChanged, onClose }: PublishDialogProps) {
  const isPublish = step === 'publish';
  const { recipeVersionId, version: expectedVersion, versionNumber } = version;
  return (
    <CommandDialog
      titleKey={`production.recipe.${step}.title`}
      titleVars={{ number: versionNumber }}
      bodyKey={`production.recipe.${step}.body`}
      confirmKey={`production.recipe.${step}`}
      cancelKey="production.recipe.keep"
      isDanger={!isPublish}
      schema={isPublish ? publishRecipeVersionCommandSchema : retireRecipeVersionCommandSchema}
      send={(command: PublishRecipeVersionCommand) =>
        isPublish ? api.publishRecipeVersion(command) : api.retireRecipeVersion(command)
      }
      body={{ recipeVersionId, expectedVersion }}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}
