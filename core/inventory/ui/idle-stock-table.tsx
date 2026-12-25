import type { IdleStock, IdleStockLine } from '@loomtiq/contracts';
import { DisabledReason, quantityText, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { countText, idleEmptyKey, idleLineName } from './stock-health-figures';
import { HealthCard } from './stock-health-card';
import type { StockHealth } from './use-stock-health';

type IdleDaysSelectProps = Pick<StockHealth, 'dayChoices' | 'idleDays' | 'onDaysChange'>;

/** The days a pack offers. Without a choice there is nothing to ask. */
function IdleDaysSelect({ dayChoices, idleDays, onDaysChange }: IdleDaysSelectProps) {
  const t = useMessages();
  if (dayChoices.length === 0 || idleDays === null) {
    return null;
  }
  return (
    <Select
      aria-label={t('inventory.mis.idle.days')}
      value={String(idleDays)}
      options={dayChoices.map((days) => ({
        value: String(days),
        label: t('inventory.mis.idle.daysOption', { days }),
      }))}
      onChange={(days) => {
        onDaysChange(Number(days));
      }}
    />
  );
}

/** A line has no key of its own: the server groups stock by item, variant and lot. */
function lineKey({ item, variant, lotCode, quantity }: IdleStockLine): string {
  return JSON.stringify([item.id, variant?.id, lotCode, quantity.unit]);
}

function IdleLines({ lines }: Pick<IdleStock, 'lines'>) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.mis.idle.title')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.mis.idle.column.line')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.mis.idle.column.packages')}
          </th>
          <th scope="col" className="lq-qty">
            {t('inventory.mis.idle.column.quantity')}
          </th>
          <th scope="col" className="lq-qty">
            {t('inventory.mis.idle.column.lastMoved')}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={lineKey(line)}>
            <td>{idleLineName(line)}</td>
            <td className="lq-qty">{countText(line.packages)}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
            <td className="lq-qty">{t('inventory.mis.idle.ago', { days: line.idleDays })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The two columns of the mockup that nothing fills yet, each with what it waits for. */
function IdleColumnsToCome() {
  const t = useMessages();
  return (
    <div className="lq-actions">
      <DisabledReason reason={t('inventory.mis.idle.lastOrder.reason')}>
        {t('inventory.mis.idle.lastOrder')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.mis.idle.suggestion.reason')}>
        {t('inventory.mis.idle.suggestion')}
      </DisabledReason>
    </div>
  );
}

/** The stock that has waited longest without a movement, for the days chosen. */
export function IdleStockCard({ health }: { health: StockHealth }) {
  const t = useMessages();
  return (
    <HealthCard
      titleKey="inventory.mis.idle.title"
      errorKey="inventory.mis.idle.error"
      headerEnd={<IdleDaysSelect {...health} />}
      part={health.idleStock}
      emptyKeyOf={idleEmptyKey}
      footer={<IdleColumnsToCome />}
    >
      {({ lines, items }) => (
        <>
          <IdleLines lines={lines} />
          <p className="lq-section-note">
            {t('inventory.mis.idle.note', { count: countText(items) })}
          </p>
        </>
      )}
    </HealthCard>
  );
}
