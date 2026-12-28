import type { ProductionOrderEvent } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { OrderStatusChip } from './order-status-chip';
import { catalogueText, type Translate } from './refusal-words';
import { TitledTable } from './titled-table';

/** What happened and, for a cancel or a reversal, the reason the person chose. */
function whyText({ reason, reasonCode }: ProductionOrderEvent, t: Translate): string {
  // The status already says "Cancelled", so only the reason is added.
  if (reason === 'cancelled') {
    return reasonCode === null
      ? textOrDash(null)
      : catalogueText(`production.order.cancel.reason.${reasonCode}`, reasonCode, t);
  }
  const happened = t(`production.order.history.reason.${reason}`);
  if (reasonCode === null) {
    return happened;
  }
  const chosen = catalogueText(`production.order.reverse.reason.${reasonCode}`, reasonCode, t);
  return `${happened}: ${chosen}`;
}

/** Who moved the order on, when and why, oldest first. */
export function StatusHistory({ history }: { history: readonly ProductionOrderEvent[] }) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
    <TitledTable
      title={t('production.order.history')}
      headings={
        <>
          <th scope="col">{t('production.orders.column.status')}</th>
          <th scope="col">{t('production.order.history.who')}</th>
          <th scope="col">{t('production.order.history.when')}</th>
          <th scope="col">{t('production.order.history.why')}</th>
        </>
      }
    >
      {history.map((event) => (
        <tr key={`${event.at} ${event.reason} ${event.movementId ?? ''}`}>
          <td>
            <OrderStatusChip status={event.to} />
          </td>
          <td>{event.by.name}</td>
          <td>{clock.formatDateTime(event.at)}</td>
          <td>{whyText(event, t)}</td>
        </tr>
      ))}
    </TitledTable>
  );
}
