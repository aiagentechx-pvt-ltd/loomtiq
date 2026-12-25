import { useState } from 'react';
import {
  publishRecipeVersionCommandSchema,
  retireRecipeVersionCommandSchema,
  type PublishRecipeVersionCommand,
  type RecipeVersion,
} from '@loomtiq/contracts';
import { ConfirmDialog, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ProductionApi } from './production-api';
import { recipeRefusalWords } from './refusal-words';
import { useProductionCommand } from './use-production-command';

export type VersionStep = 'publish' | 'retire';

export interface PublishDialogProps {
  api: Pick<ProductionApi, 'publishRecipeVersion' | 'retireRecipeVersion'>;
  step: VersionStep;
  version: RecipeVersion;
  /** The version changed, here or by someone else, so the recipe is read again. */
  onChanged: () => void;
  onClose: () => void;
}

/** Asks before a version is opened to orders, or closed to new ones. A refusal stays in the dialog. */
export function PublishDialog({ api, step, version, onChanged, onClose }: PublishDialogProps) {
  const t = useMessages();
  const [failure, setFailure] = useState<string | null>(null);
  const isPublish = step === 'publish';
  const { run, isBusy, isLocked } = useProductionCommand({
    schema: isPublish ? publishRecipeVersionCommandSchema : retireRecipeVersionCommandSchema,
    send: (command: PublishRecipeVersionCommand) =>
      isPublish ? api.publishRecipeVersion(command) : api.retireRecipeVersion(command),
    onDone: onChanged,
    onInvalid: ({ message }) => {
      // The body comes from a version the server sent, so this is a fault of the screen.
      throw new Error(`Version ${version.recipeVersionId} makes no command: ${message}`);
    },
    onRefused: (refused) => {
      setFailure(recipeRefusalWords(refused, t));
    },
    onNotJudged: setFailure,
  });
  const { recipeVersionId, version: expectedVersion, versionNumber } = version;
  return (
    <ConfirmDialog
      open
      titleKey={`production.recipe.${step}.title`}
      titleVars={{ number: versionNumber }}
      body={t(`production.recipe.${step}.body`)}
      confirmKey={`production.recipe.${step}`}
      cancelKey="production.recipe.keep"
      danger={!isPublish}
      busy={isBusy}
      onConfirm={() => {
        setFailure(null);
        void run({ recipeVersionId, expectedVersion });
      }}
      onCancel={() => {
        // Closing with an unknown result would let a reopened dialog make a new command id.
        if (isLocked) {
          return;
        }
        if (failure === null) {
          onClose();
        } else {
          onChanged();
        }
      }}
    >
      {failure === null ? null : <InlineAlert tone="error" title={failure} />}
    </ConfirmDialog>
  );
}
