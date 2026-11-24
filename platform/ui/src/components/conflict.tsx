import { Button } from 'antd';
import { useBranchClock, useMessages } from '../provider/use-ui';

export interface ConflictField {
  id: string;
  label: string;
  latest: string;
  userValue?: string;
  userEdited: boolean;
  serverChanged: boolean;
  previous?: string;
}

export interface ConflictPanelProps {
  changedBy: string;
  changedAt: string;
  fields: ConflictField[];
  onReapply: (id: string) => void;
  onReapplyAll: () => void;
  onSave: () => void;
}

export function ConflictPanel({
  changedBy,
  changedAt,
  fields,
  onReapply,
  onReapplyAll,
  onSave,
}: ConflictPanelProps) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const editable = fields.filter((field) => field.userEdited);
  return (
    <div>
      <p role="alert" aria-live="assertive">
        {t('conflict.banner', { name: changedBy, when: formatDateTime(changedAt) })}
      </p>
      {fields
        .filter((field) => field.serverChanged)
        .map((field) => (
          <div key={field.id} className="lq-changed">
            <span>{field.label}</span>
            <span>{field.latest}</span>
            <span>{t('conflict.changed')}</span>
            {field.userEdited ? null : (
              <p>
                {t('conflict.untouched', {
                  field: field.label,
                  previous: field.previous ?? '',
                })}
              </p>
            )}
          </div>
        ))}
      <aside aria-label={t('conflict.yours')}>
        <h2>{t('conflict.yours')}</h2>
        {editable.map((field) => (
          <div key={field.id}>
            <span>{field.label}</span>
            <span>{field.userValue}</span>
            <Button onClick={() => onReapply(field.id)}>{t('conflict.reapply')}</Button>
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
