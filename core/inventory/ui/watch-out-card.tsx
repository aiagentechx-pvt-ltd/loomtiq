import { InlineAlert, SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { HomeWork } from './use-home-work';

const REVIEW_NUMBERS_SHOWN = 3;
const NUMBERS_SEPARATOR = ', ';

export interface WatchOutCardProps {
  work: Pick<HomeWork, 'putAway' | 'inReview'>;
  /** Called by the quality hold alert's action; without it the action is not drawn. */
  onOpenPutAway?: () => void;
  /** Called by the review alert's action; without it the action is not drawn. */
  onOpenCounts?: () => void;
}

/** The numbers of the counts in review: the first few, then how many more wait. */
function reviewNumbersOf(numbers: readonly string[]): string {
  const shown = numbers.slice(0, REVIEW_NUMBERS_SHOWN);
  const more = numbers.length - shown.length;
  return (more > 0 ? [...shown, `+${more}`] : shown).join(NUMBERS_SEPARATOR);
}

/**
 * What needs a look: pallets or lines on quality hold, and counts waiting for review. Both come
 * from reads the home already makes. A read that did not finish draws no alert; one that failed
 * says so instead of claiming all is well.
 */
export function WatchOutCard({ work, onOpenPutAway, onOpenCounts }: WatchOutCardProps) {
  const t = useMessages();
  const { putAway, inReview } = work;
  const onHold = putAway.kind === 'ready' ? putAway.value.qc_hold : 0;
  const reviewNumbers =
    inReview.kind === 'ready' ? inReview.value.rows.map((row) => row.number) : [];
  const readsSettled = putAway.kind !== 'loading' && inReview.kind !== 'loading';
  const readFailed = putAway.kind === 'failed' || inReview.kind === 'failed';
  const nothingToSee = onHold === 0 && reviewNumbers.length === 0;
  return (
    <SectionCard title={t('inventory.home.watchOut.title')}>
      <Stack>
        {onHold > 0 && (
          <InlineAlert
            tone="warning"
            title={t('inventory.home.watchOut.qcHold', { count: onHold })}
            action={
              onOpenPutAway && {
                label: t('inventory.home.watchOut.openPutAway'),
                onClick: onOpenPutAway,
              }
            }
          />
        )}
        {reviewNumbers.length > 0 && (
          <InlineAlert
            tone="warning"
            title={t('inventory.home.watchOut.review', {
              numbers: reviewNumbersOf(reviewNumbers),
            })}
            action={
              onOpenCounts && {
                label: t('inventory.home.watchOut.openCounts'),
                onClick: onOpenCounts,
              }
            }
          />
        )}
        {readsSettled && readFailed && (
          <p className="lq-section-note">{t('inventory.home.watchOut.failed')}</p>
        )}
        {readsSettled && !readFailed && nothingToSee && (
          <p className="lq-section-note">{t('inventory.home.watchOut.nothing')}</p>
        )}
        <p className="lq-section-note">{t('inventory.home.watchOut.capacity')}</p>
      </Stack>
    </SectionCard>
  );
}
