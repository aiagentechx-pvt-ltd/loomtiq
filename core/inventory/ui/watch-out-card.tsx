import type { NearlyFullPlaces } from '@loomtiq/contracts';
import { InlineAlert, SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { HomeWork } from './use-home-work';

const REVIEW_NUMBERS_SHOWN = 3;
const FULL_PLACES_SHOWN = 3;
const NAMES_SEPARATOR = ', ';

export interface WatchOutCardProps {
  work: Pick<HomeWork, 'putAway' | 'inReview' | 'nearlyFull'>;
  /** Called by the quality hold alert's action; without it the action is not drawn. */
  onOpenPutAway?: () => void;
  /** Called by the review alert's action; without it the action is not drawn. */
  onOpenCounts?: () => void;
}

/**
 * The numbers of the counts in review: the first few, then how many more were read, with a
 * trailing "+" when another page waits (as the Open counts tile marks it).
 */
function reviewNumbersOf(numbers: readonly string[], hasMore: boolean): string {
  const shown = numbers.slice(0, REVIEW_NUMBERS_SHOWN);
  const more = numbers.length - shown.length;
  const morePart = more > 0 ? `+${more}` : '';
  const tail = hasMore ? `${morePart}+` : morePart;
  return (tail === '' ? shown : [...shown, tail]).join(NAMES_SEPARATOR);
}

/** The alert that places fill up: the fullest with their units and capacity, then how many more. */
function NearlyFullAlert({ places, placeCount }: NearlyFullPlaces) {
  const t = useMessages();
  if (placeCount === 0) return null;
  const shown = places
    .slice(0, FULL_PLACES_SHOWN)
    .map(({ code, used, capacityUnits }) =>
      t('inventory.home.watchOut.fullPlace', { code, used, capacity: capacityUnits }),
    );
  const more = placeCount - shown.length;
  const names = (more > 0 ? [...shown, `+${more}`] : shown).join(NAMES_SEPARATOR);
  return (
    <InlineAlert tone="info" title={t('inventory.home.watchOut.nearlyFull', { places: names })} />
  );
}

/**
 * What needs a look: pallets or lines on quality hold, counts waiting for review, and places that
 * fill up. A read that did not finish draws no alert; one that failed says so; the all-clear
 * shows only when every read came back, so missing access never reads as
 * nothing to see.
 */
export function WatchOutCard({ work, onOpenPutAway, onOpenCounts }: WatchOutCardProps) {
  const t = useMessages();
  const { putAway, inReview, nearlyFull } = work;
  const reads = [putAway, inReview, nearlyFull];
  const onHold = putAway.kind === 'ready' ? putAway.value.counts.qc_hold : 0;
  const reviewNumbers =
    inReview.kind === 'ready' ? inReview.value.rows.map((row) => row.number) : [];
  const readsSettled = reads.every((read) => read.kind !== 'loading');
  const allRead = reads.every((read) => read.kind === 'ready');
  const reviewHasMore = inReview.kind === 'ready' && inReview.value.hasMore;
  const readFailed = reads.some((read) => read.kind === 'failed');
  const fullPlaceCount = nearlyFull.kind === 'ready' ? nearlyFull.value.placeCount : 0;
  const nothingToSee = onHold === 0 && reviewNumbers.length === 0 && fullPlaceCount === 0;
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
              numbers: reviewNumbersOf(reviewNumbers, reviewHasMore),
            })}
            action={
              onOpenCounts && {
                label: t('inventory.home.watchOut.openCounts'),
                onClick: onOpenCounts,
              }
            }
          />
        )}
        {nearlyFull.kind === 'ready' && <NearlyFullAlert {...nearlyFull.value} />}
        {readsSettled && readFailed && (
          <p className="lq-section-note">{t('inventory.home.watchOut.failed')}</p>
        )}
        {allRead && nothingToSee && (
          <p className="lq-section-note">{t('inventory.home.watchOut.nothing')}</p>
        )}
      </Stack>
    </SectionCard>
  );
}
