import type { RecipeVersion } from '@loomtiq/contracts';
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
  onDone: () => void;
  onClose: () => void;
}

/** Asks before a version is opened to orders, or closed to new ones. A refusal stays in the dialog. */
export function PublishDialog({ api, step, version, onDone, onClose }: PublishDialogProps) {
  const t = useMessages();
  const { run, failure, isBusy, isLocked } = useProductionCommand({
    send: step === 'publish' ? api.publishRecipeVersion : api.retireRecipeVersion,
    refusalWords: (refused) => recipeRefusalWords(refused, t),
    onDone,
  });
  const change = { recipeVersionId: version.recipeVersionId, expectedVersion: version.version };
  return (
    <ConfirmDialog
      open
      titleKey={`production.recipe.${step}.title`}
      titleVars={{ number: version.versionNumber }}
      body={t(`production.recipe.${step}.body`)}
      confirmKey={`production.recipe.${step}`}
      cancelKey="production.recipe.keep"
      danger={step === 'retire'}
      busy={isBusy}
      onConfirm={() => void run((commandId) => ({ commandId, ...change }), JSON.stringify(change))}
      onCancel={() => {
        // Closing with an unknown result would let a reopened dialog make a new command id.
        if (!isLocked) {
          onClose();
        }
      }}
    >
      {failure === null ? null : <InlineAlert tone="error" title={failure} />}
    </ConfirmDialog>
  );
}
