import type { RecipeVersion } from '@loomtiq/contracts';
import { Button, DisabledReason, type ActionGrant } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { mayDo } from './production-permission';
import type { VersionStep } from './publish-dialog';

export interface RecipeVersionActionsProps {
  version: RecipeVersion;
  grants: readonly ActionGrant[];
  /** The signed-in person, who may not publish what they wrote. */
  personId: string;
  /** Absent when no version can be written here. */
  onWrite?: (overwrites: boolean) => void;
  onStep: (step: VersionStep) => void;
}

function PublishAction({ isOwn, onPublish }: { isOwn: boolean; onPublish: () => void }) {
  const t = useMessages();
  if (isOwn) {
    return (
      <DisabledReason primary reason={t('production.recipe.publish.ownVersion')}>
        {t('production.recipe.publish')}
      </DisabledReason>
    );
  }
  return (
    <Button primary onClick={onPublish}>
      {t('production.recipe.publish')}
    </Button>
  );
}

/** What the person may do with the version on show. */
export function RecipeVersionActions(props: RecipeVersionActionsProps) {
  const { version, grants, personId, onWrite, onStep } = props;
  const t = useMessages();
  const isOwn = version.createdBy.id === personId;
  const write = mayDo(grants, 'production.recipe.save') ? onWrite : undefined;
  const mayApprove = mayDo(grants, 'production.recipe.approve');
  return (
    <div className="lq-page-actions">
      {write !== undefined && isOwn && version.status === 'draft' ? (
        <Button
          onClick={() => {
            write(true);
          }}
        >
          {t('production.recipe.edit')}
        </Button>
      ) : null}
      {write !== undefined ? (
        <Button
          onClick={() => {
            write(false);
          }}
        >
          {t('production.recipe.newVersion')}
        </Button>
      ) : null}
      {mayApprove && version.status === 'draft' ? (
        <PublishAction
          isOwn={isOwn}
          onPublish={() => {
            onStep('publish');
          }}
        />
      ) : null}
      {mayApprove && version.status === 'published' ? (
        <Button
          onClick={() => {
            onStep('retire');
          }}
        >
          {t('production.recipe.retire')}
        </Button>
      ) : null}
    </div>
  );
}
