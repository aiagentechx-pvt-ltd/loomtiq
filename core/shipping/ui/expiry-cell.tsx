import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { PickFacts } from './pick-order';

/** Why the stock cannot go, or that it goes out of order; null when there is nothing to say. */
export function pickNoteKey(facts: PickFacts | undefined, isPicked: boolean): MessageKey | null {
  if (facts?.belowMinimumLife) {
    return 'shipping.form.expiry.shortLifeReason';
  }
  return isPicked && facts?.isFirstToExpire === false ? 'shipping.form.expiry.notFirst' : null;
}

/** The expiry date with its lot, the "Short life" tag, and the note of `pickNoteKey`. */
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
  const { lotCode, expiryDate, belowMinimumLife } = facts;
  const noteKey = pickNoteKey(facts, isPicked);
  return (
    <>
      {textOrDash(expiryDate && formatPlainDate(expiryDate))}
      {lotCode === null ? null : <div>{t('shipping.form.expiry.lot', { lot: lotCode })}</div>}
      {belowMinimumLife ? (
        <StatusChip tone="warning" shape="triangle">
          {t('shipping.form.expiry.shortLife')}
        </StatusChip>
      ) : null}
      {noteKey === null ? null : (
        <p id={noteId} role={isPicked ? 'status' : undefined} className="lq-field-hint">
          {t(noteKey)}
        </p>
      )}
    </>
  );
}
