import { useId } from 'react';
import { EmptyState, SectionCard, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const allTasksValue = 'all';

/** The task list of the mockup, turned off with its reason: no task list is built yet. */
export function NextUpCard() {
  const t = useMessages();
  const reasonId = useId();
  return (
    <SectionCard
      title={t('inventory.home.nextUp.title')}
      headerEnd={
        <>
          <Select
            aria-label={t('inventory.home.nextUp.taskType.label')}
            aria-describedby={reasonId}
            width="compact"
            disabled
            value={allTasksValue}
            options={[{ value: allTasksValue, label: t('inventory.home.nextUp.taskType.all') }]}
          />
          <span id={reasonId} className="lq-section-note">
            {t('inventory.home.nextUp.taskType.reason')}
          </span>
        </>
      }
    >
      <EmptyState kind="nothing-yet" titleKey="inventory.home.nextUp.empty" compact />
    </SectionCard>
  );
}

/** Where alerts will be drawn, with a note that none are set up yet. */
export function WatchOutCard() {
  const t = useMessages();
  return (
    <SectionCard title={t('inventory.home.watchOut.title')}>
      <p className="lq-section-note">{t('inventory.home.watchOut.note')}</p>
    </SectionCard>
  );
}
