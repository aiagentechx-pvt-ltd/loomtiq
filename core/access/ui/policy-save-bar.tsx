import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PolicySaveBarProps {
  /** How many values are changed and not saved. */
  changeCount: number;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

/** The save state, kept in view at the foot of the page. */
export function PolicySaveBar({ changeCount, saving, onSave, onDiscard }: PolicySaveBarProps) {
  const t = useMessages();
  const dirty = changeCount > 0;
  return (
    <div
      role="region"
      aria-label={t('access.policy.footer.label')}
      className="lq-sticky-actions lq-policy-savebar"
    >
      <span role="status">
        {dirty
          ? t('access.policy.footer.dirty', { count: changeCount })
          : t('access.policy.footer.clean')}
      </span>
      <Button disabled={!dirty || saving} onClick={onDiscard}>
        {t('access.policy.discard')}
      </Button>
      <Button primary disabled={!dirty || saving} onClick={onSave}>
        {t('access.policy.save')}
      </Button>
    </div>
  );
}
