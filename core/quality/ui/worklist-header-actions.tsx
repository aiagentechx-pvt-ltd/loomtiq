import { DisabledReason, ViewToggle } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export type WorklistScope = 'team' | 'mine';

export interface WorklistHeaderActionsProps {
  scope: WorklistScope;
  onScopeChange: (scope: WorklistScope) => void;
}

/** The header's scope toggle, and the request for material that cannot be made here yet. */
export function WorklistHeaderActions({ scope, onScopeChange }: WorklistHeaderActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <ViewToggle<WorklistScope>
        aria-label={t('quality.scope.label')}
        items={[
          { key: 'mine', label: t('quality.scope.mine') },
          { key: 'team', label: t('quality.scope.team') },
        ]}
        value={scope}
        onChange={onScopeChange}
      />
      <DisabledReason reason={t('quality.requestMaterial.reason')}>
        {t('quality.requestMaterial')}
      </DisabledReason>
    </div>
  );
}
