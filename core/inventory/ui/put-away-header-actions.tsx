import { useId } from 'react';
import { DisabledReason, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const allStoresValue = 'all';

/**
 * The two header actions of the mockup, both turned off: the branch is the only store, and
 * forklift tasks are not built. Each shows why, so the slot is visible and not missing.
 */
export function PutAwayHeaderActions() {
  const t = useMessages();
  const storeReasonId = useId();
  return (
    <div className="lq-page-actions">
      <Select
        aria-label={t('inventory.putAway.store.label')}
        aria-describedby={storeReasonId}
        width="compact"
        disabled
        value={allStoresValue}
        options={[{ value: allStoresValue, label: t('inventory.putAway.store.all') }]}
      />
      <span id={storeReasonId} className="lq-section-note">
        {t('inventory.putAway.store.reason')}
      </span>
      <DisabledReason primary reason={t('inventory.putAway.forklift.reason')}>
        {t('inventory.putAway.forklift.assign')}
      </DisabledReason>
    </div>
  );
}
