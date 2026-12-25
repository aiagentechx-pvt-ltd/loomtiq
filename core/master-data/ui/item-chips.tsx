import { StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

interface ItemStatusChipsProps {
  active: boolean;
  /** The item lacks an attribute that its class requires. Left out where the read does not say. */
  incomplete?: boolean;
}

export function ItemStatusChips({ active, incomplete }: ItemStatusChipsProps) {
  const t = useMessages();
  return (
    <>
      <StatusChip tone={active ? 'success' : 'neutral'}>
        {t(active ? 'status.active' : 'status.inactive')}
      </StatusChip>{' '}
      {incomplete ? <StatusChip tone="warning">{t('item.chip.incomplete')}</StatusChip> : null}
    </>
  );
}
