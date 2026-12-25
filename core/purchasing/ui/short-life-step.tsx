import { useEffect, useRef } from 'react';
import { formatPlainDate, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { rowName } from './receiving-line-cells';
import type { ReceivingSession } from './receiving-session';
import type { ShortLifeLine } from './short-life-refusal';

function ShortLifeWords({ line, mayConfirm }: { line: ShortLifeLine; mayConfirm: boolean }) {
  const t = useMessages();
  const { lot } = line;
  if (lot === null) return line.reason;
  return t(
    mayConfirm
      ? 'inventory.refusal.receiptLifeTooShort'
      : 'inventory.refusal.receiptLifeNotAccepted',
    { lot: lot.code, date: formatPlainDate(lot.expiryDate) },
  );
}

/**
 * The lines whose lot has too little life left, and the button that accepts them. A tenant that
 * refuses short life gets the lines without the button (ADR-0038 D4).
 */
export function ShortLifeStep({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  const { shortLife } = session;
  const firstLineRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (shortLife !== null) firstLineRef.current?.focus();
  }, [shortLife]);
  if (shortLife === null) return null;
  const { lines, mayConfirm } = shortLife;
  return (
    <InlineAlert
      tone={mayConfirm ? 'warning' : 'error'}
      title={t(
        mayConfirm
          ? 'purchasing.receiving.shortLife.title'
          : 'purchasing.receiving.shortLife.refusedTitle',
      )}
      description={
        <ul>
          {lines.map((line, index) => (
            <li key={line.lineId} ref={index === 0 ? firstLineRef : undefined} tabIndex={-1}>
              <strong>{rowName(line, t)}</strong>{' '}
              <ShortLifeWords line={line} mayConfirm={mayConfirm} />
            </li>
          ))}
        </ul>
      }
      action={
        mayConfirm
          ? {
              label: t('purchasing.receiving.shortLife.confirm'),
              onClick: () => void session.confirmShortLife(),
              button: true,
            }
          : undefined
      }
    />
  );
}
