import { Tabs } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * Which movements the list shows. Every movement the server holds is posted, so Done is the only
 * list; the open lists are drawn turned off until the server has them.
 */
export function MovementTabs() {
  const t = useMessages();
  return (
    <Tabs
      aria-label={t('inventory.movementList.tabs')}
      items={[
        {
          key: 'all-open',
          label: t('inventory.movementList.allOpen'),
          disabledReason: t('inventory.movementList.allOpen.reason'),
        },
        {
          key: 'needs-approval',
          label: t('inventory.movementList.needsApproval'),
          disabledReason: t('inventory.movementList.needsApproval.reason'),
        },
        { key: 'done', label: t('inventory.movementList.done') },
      ]}
      active="done"
      onChange={() => undefined}
    />
  );
}
