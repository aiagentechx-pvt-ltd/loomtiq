import { useRef, useState } from 'react';
import { keepOpenDisposition } from '@loomtiq/contracts';
import { Button, ConfirmDialog, quantityText } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { rowName } from './receiving-line-cells';
import type { ReceivingLineState } from './receiving-line';

type RecordedDiscrepancy = ReceivingLineState['discrepancies'][number];
type Translate = ReturnType<typeof useMessages>;

const kindWords = {
  short: 'purchasing.receiving.kind.short',
  excess: 'purchasing.receiving.kind.excess',
  damaged: 'purchasing.receiving.kind.damaged',
  wrong_item: 'purchasing.receiving.kind.wrong_item',
} as const satisfies Record<RecordedDiscrepancy['kind'], MessageKey>;

const dispositionWords = new Map<string, MessageKey>([
  ['accept', 'purchasing.receiving.disposition.accept'],
  ['return', 'purchasing.receiving.disposition.return'],
  ['claim', 'purchasing.receiving.disposition.claim'],
  ['inspect', 'purchasing.receiving.disposition.inspect'],
  [keepOpenDisposition, 'purchasing.receiving.disposition.keep_open'],
]);

/** The word of a decision, or its key when a newer server sends one this screen has no word for. */
function dispositionText(disposition: string, t: Translate): string {
  const word = dispositionWords.get(disposition);
  return word === undefined ? disposition : t(word);
}

/** A discrepancy as the page names it: its kind, quantity and decision. */
function discrepancyText({ kind, quantity, disposition }: RecordedDiscrepancy, t: Translate) {
  return `${t(kindWords[kind])} · ${quantityText(quantity)} · ${dispositionText(disposition, t)}`;
}

/** The discrepancies a line holds, each with a button to remove it. */
export function RecordedDiscrepancies(props: {
  line: ReceivingLineState;
  removalDisabled: boolean;
  onRemove: (discrepancyIndex: number) => void;
}) {
  const t = useMessages();
  const { line } = props;
  if (line.discrepancies.length === 0) return null;
  return (
    <section aria-label={t('purchasing.receiving.discrepancies')}>
      <ul>
        {line.discrepancies.map((discrepancy, index) => (
          <li key={`${discrepancy.kind}-${index}`}>
            {discrepancyText(discrepancy, t)}
            {discrepancy.photoFileIds.length === 0
              ? null
              : ` · ${t('purchasing.receiving.photos.count', { count: discrepancy.photoFileIds.length })}`}{' '}
            <Button
              kind="link"
              size="small"
              disabled={props.removalDisabled}
              aria-label={t('purchasing.receiving.removeDiscrepancy.for', {
                discrepancy: discrepancyText(discrepancy, t),
                row: rowName(line, t),
              })}
              onClick={() => props.onRemove(index)}
            >
              {t('purchasing.receiving.removeDiscrepancy')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface AskedRemoval {
  discrepancyIndex: number;
  question: string;
  hasPhotos: boolean;
}

/**
 * Asks before a discrepancy of the line is removed. The question stays while the dialog closes, when
 * the discrepancy is already gone. The button that asked is gone too, so the focus goes to
 * `actionsRef`, the actions of the line.
 */
export function useDiscrepancyRemoval(
  line: ReceivingLineState,
  removeDiscrepancy: (discrepancyIndex: number) => void,
) {
  const t = useMessages();
  const actionsRef = useRef<HTMLDivElement>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [asked, setAsked] = useState<AskedRemoval | null>(null);
  const wasRemoved = useRef(false);

  function ask(discrepancyIndex: number) {
    const discrepancy = line.discrepancies[discrepancyIndex];
    if (discrepancy === undefined) return;
    const question = t('purchasing.receiving.removeDiscrepancy.body', {
      discrepancy: discrepancyText(discrepancy, t),
      row: rowName(line, t),
    });
    wasRemoved.current = false;
    setAsked({ discrepancyIndex, question, hasPhotos: discrepancy.photoFileIds.length > 0 });
    setIsAsking(true);
  }

  const dialog = asked && (
    <ConfirmDialog
      open={isAsking}
      titleKey="purchasing.receiving.removeDiscrepancy.title"
      body={asked.question}
      danger
      confirmKey="purchasing.receiving.removeDiscrepancy.confirm"
      onConfirm={() => {
        // The button stays until the dialog has closed: a second Enter would remove the next one.
        if (wasRemoved.current) return;
        wasRemoved.current = true;
        setIsAsking(false);
        removeDiscrepancy(asked.discrepancyIndex);
      }}
      onCancel={() => setIsAsking(false)}
      afterClose={() => {
        if (wasRemoved.current) actionsRef.current?.focus();
      }}
    >
      {asked.hasPhotos ? <p>{t('purchasing.receiving.removeDiscrepancy.photosStay')}</p> : null}
    </ConfirmDialog>
  );
  return { ask, actionsRef, dialog };
}
