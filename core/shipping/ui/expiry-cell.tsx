import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PickFacts } from './pick-order';

/** The lot and its expiry date, the "Short life" tag, and a note on stock picked out of order. */
export function ExpiryCell(props: {
  facts: PickFacts | undefined;
  isPicked: boolean;
  /** Names the reason, for the control it explains. */
  reasonId?: string;
}) {
  const t = useMessages();
  const { facts, isPicked, reasonId } = props;
  if (facts === undefined) {
    return textOrDash(null);
  }
  const { lotCode, expiryDate, belowMinimumLife, isFirstToExpire } = facts;
  return (
    <>
      {expiryDate === null ? textOrDash(null) : formatPlainDate(expiryDate)}
      {lotCode === null ? null : <div>{t('shipping.form.expiry.lot', { lot: lotCode })}</div>}
      {belowMinimumLife ? (
        <>
          <StatusChip tone="warning" shape="triangle">
            {t('shipping.form.expiry.shortLife')}
          </StatusChip>
          <p id={reasonId} className="lq-field-hint">
            {t('shipping.form.expiry.shortLifeReason')}
          </p>
        </>
      ) : null}
      {isPicked && !isFirstToExpire ? (
        <p role="status" className="lq-field-hint">
          {t('shipping.form.expiry.notFirst')}
        </p>
      ) : null}
    </>
  );
}
