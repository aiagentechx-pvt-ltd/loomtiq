import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PickFacts } from './pick-order';

/** The expiry date with its lot, the "Short life" tag, and a note on stock that cannot go, or goes out of order. */
export function ExpiryCell(props: {
  facts: PickFacts | undefined;
  isPicked: boolean;
  /** Names the note, for the control it explains. */
  noteId?: string;
}) {
  const t = useMessages();
  const { facts, isPicked, noteId } = props;
  if (facts === undefined) {
    return textOrDash(null);
  }
  const { lotCode, expiryDate, belowMinimumLife, isFirstToExpire } = facts;
  return (
    <>
      {textOrDash(expiryDate && formatPlainDate(expiryDate))}
      {lotCode === null ? null : <div>{t('shipping.form.expiry.lot', { lot: lotCode })}</div>}
      {belowMinimumLife ? (
        <>
          <StatusChip tone="warning" shape="triangle">
            {t('shipping.form.expiry.shortLife')}
          </StatusChip>
          <p id={noteId} className="lq-field-hint">
            {t('shipping.form.expiry.shortLifeReason')}
          </p>
        </>
      ) : null}
      {isPicked && !belowMinimumLife && !isFirstToExpire ? (
        <p id={noteId} className="lq-field-hint">
          {t('shipping.form.expiry.notFirst')}
        </p>
      ) : null}
    </>
  );
}
