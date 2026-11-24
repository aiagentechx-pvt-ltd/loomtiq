import { Button } from 'antd';
import type { ReactNode } from 'react';
import type { ConflictFieldView } from '../patterns/conflict-diff';
import { useBranchClock, useMessages } from '../provider/use-ui';

export interface SaveConflictViewProps {
  changedBy: string;
  changedAt: string;
  fields: readonly ConflictFieldView[];
  onReapply: (id: string) => void;
  onReapplyAll: () => void;
  onSave: () => void;
  children?: ReactNode;
}

export function SaveConflictView({
  changedBy,
  changedAt,
  fields,
  onReapply,
  onReapplyAll,
  onSave,
  children,
}: SaveConflictViewProps) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const edited = fields.filter((field) => field.userEdited);
  return (
    <div className="lq-conflict">
      <p className="lq-conflict-banner" role="alert" aria-live="assertive">
        {t('conflict.banner', { name: changedBy, when: formatDateTime(changedAt) })}
      </p>
      <div>{children}</div>
      <aside aria-label={t('conflict.yours')}>
        <h2>{t('conflict.yours')}</h2>
        {edited.map((field) => (
          <div key={field.id}>
            <span>{field.label}</span>
            <span>{field.userValue}</span>
            <Button
              onClick={() => {
                onReapply(field.id);
              }}
            >
              {t('conflict.reapply')}
            </Button>
          </div>
        ))}
        <Button onClick={onReapplyAll}>{t('conflict.reapplyAll')}</Button>
        <Button type="primary" onClick={onSave}>
          {t('conflict.save')}
        </Button>
      </aside>
    </div>
  );
}
