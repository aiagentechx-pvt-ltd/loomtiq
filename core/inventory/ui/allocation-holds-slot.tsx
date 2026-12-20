import { DisabledReason, EmptyState, PlanTableCard, SectionCard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * The mockup's Who is holding stock card, as a slot: its headings, the nothing-yet note and the
 * two turned-off actions, each with its reason, until holds that waited long can be read.
 */
export function AllocationHoldsSlot() {
  const t = useMessages();
  return (
    <SectionCard
      title={t('inventory.allocation.holds.title')}
      headerEnd={t('inventory.allocation.holds.caption')}
    >
      <PlanTableCard label={t('inventory.allocation.holds.table')}>
        <table className="lq-plan-table" aria-label={t('inventory.allocation.holds.table')}>
          <thead>
            <tr>
              <th scope="col">{t('inventory.allocation.holds.column.hold')}</th>
              <th scope="col">{t('inventory.allocation.holds.column.heldFor')}</th>
              <th scope="col">{t('inventory.allocation.holds.column.itemLot')}</th>
              <th scope="col" className="lq-qty">
                {t('inventory.allocation.holds.column.quantity')}
              </th>
              <th scope="col" className="lq-qty">
                {t('inventory.allocation.holds.column.daysHeld')}
              </th>
              <th scope="col">{t('inventory.allocation.holds.column.heldBy')}</th>
            </tr>
          </thead>
          <tbody />
        </table>
        <EmptyState kind="nothing-yet" titleKey="inventory.allocation.holds.empty" compact />
      </PlanTableCard>
      <div className="lq-page-actions">
        <DisabledReason reason={t('inventory.allocation.holds.releaseReason')}>
          {t('inventory.allocation.holds.release')}
        </DisabledReason>
        <DisabledReason reason={t('inventory.allocation.holds.askReason')}>
          {t('inventory.allocation.holds.ask')}
        </DisabledReason>
      </div>
    </SectionCard>
  );
}
