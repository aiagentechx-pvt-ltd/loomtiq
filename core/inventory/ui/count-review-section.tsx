import type { StockCountReview } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import {
  Button,
  ErrorState,
  InlineAlert,
  LoadingState,
  PlanTableCard,
  quantityText,
  StatusChip,
  amountWithUnit,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { useCallback, useState, type CSSProperties } from 'react';
import { countEntryPageSize, CountLinesPager } from './count-entry-table';
import { adjustmentBatchCount, lineNeedsReleaseHeldStock } from './count-review-logic';
import type { StockCountApi } from './stock-count-api';
import { useCountPost } from './use-count-post';

export { countEntryPageSize as countReviewPageSize };

type ReviewLine = StockCountReview['lines'][number];

const MINUS = '−';

function signedVarianceText(line: ReviewLine): string {
  if (line.variance === null) {
    return '—';
  }
  const { value, unit } = line.variance;
  if (compareDecimal(value, '0') === 0) {
    return amountWithUnit('0', unit);
  }
  const amount = value.startsWith('-') ? `${MINUS}${value.slice(1)}` : `+${value}`;
  return amountWithUnit(amount, unit);
}

function varianceTone(line: ReviewLine): 'negative' | 'positive' | 'neutral' {
  if (line.variance === null || compareDecimal(line.variance.value, '0') === 0) {
    return 'neutral';
  }
  return compareDecimal(line.variance.value, '0') < 0 ? 'negative' : 'positive';
}

const varianceColour: Record<ReturnType<typeof varianceTone>, CSSProperties | undefined> = {
  negative: { color: 'var(--lq-negative)' },
  positive: { color: 'var(--lq-tone-teal-strong)' },
  neutral: undefined,
};

function reviewSummaryKey(varianceLineCount: number, batches: number): MessageKey {
  if (varianceLineCount === 1) {
    return 'inventory.stockCount.review.summary.one';
  }
  if (batches <= 1) {
    return 'inventory.stockCount.review.summary.many';
  }
  return 'inventory.stockCount.review.summary.manyBatches';
}

function ReviewSummary({ review }: { review: StockCountReview }) {
  const t = useMessages();
  const batches = adjustmentBatchCount(review.varianceLineCount);
  if (review.state === 'posted' && review.postedMovementIds.length === 0) {
    return <p>{t('inventory.stockCount.review.summary.matched')}</p>;
  }
  if (review.varianceLineCount === 0) {
    return <p>{t('inventory.stockCount.review.summary.none')}</p>;
  }
  const key = reviewSummaryKey(review.varianceLineCount, batches);
  return (
    <p>
      {t(key, {
        count: review.varianceLineCount.toLocaleString('en-US'),
        batches: batches.toLocaleString('en-US'),
      })}
    </p>
  );
}

function PostedAdjustments({
  movementIds,
  movementHref,
}: {
  movementIds: readonly string[];
  movementHref?: (movementId: string) => string;
}) {
  const t = useMessages();
  if (movementIds.length === 0) {
    return null;
  }
  return (
    <p>
      {t('inventory.stockCount.posted.adjustments')}{' '}
      {movementIds.map((movementId, index) => (
        <span key={movementId}>
          {index === 0 ? null : ', '}
          {movementHref === undefined ? (
            movementId
          ) : (
            <a className="lq-code-link" href={movementHref(movementId)}>
              {movementId}
            </a>
          )}
        </span>
      ))}
    </p>
  );
}

function ReviewRow({ line }: { line: ReviewLine }) {
  const t = useMessages();
  const releaseHeld = lineNeedsReleaseHeldStock(line);
  return (
    <tr>
      <td>{line.place.code}</td>
      <td>
        {line.item.code} {line.item.name}
      </td>
      <td>
        <StatusChip tone="neutral">{t(`inventory.status.${line.status}`)}</StatusChip>
      </td>
      <td className="lq-qty">{quantityText(line.expected)}</td>
      <td className="lq-qty">{line.counted === null ? '—' : quantityText(line.counted)}</td>
      <td className="lq-qty" style={varianceColour[varianceTone(line)]}>
        {signedVarianceText(line)}
      </td>
      <td className="lq-qty">{quantityText(line.reserved)}</td>
      <td>
        {releaseHeld ? (
          <StatusChip tone="warning">{t('inventory.stockCount.review.releaseHeld')}</StatusChip>
        ) : null}
      </td>
    </tr>
  );
}

function ReviewTable({
  lines,
  page,
  onPage,
}: {
  lines: readonly ReviewLine[];
  page: number;
  onPage: (page: number) => void;
}) {
  const t = useMessages();
  const pageSize = countEntryPageSize;
  const pageCount = Math.max(1, Math.ceil(lines.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const from = current * pageSize;
  const pageLines = lines.slice(from, from + pageSize);

  return (
    <>
      <table className="lq-plan-table" aria-label={t('inventory.stockCount.review.table')}>
        <thead>
          <tr>
            <th scope="col">{t('inventory.column.location')}</th>
            <th scope="col">{t('inventory.column.item')}</th>
            <th scope="col">{t('inventory.stockCount.column.state')}</th>
            <th scope="col" className="lq-qty">
              {t('inventory.stockCount.column.expected')}
            </th>
            <th scope="col" className="lq-qty">
              {t('inventory.stockCount.column.counted')}
            </th>
            <th scope="col" className="lq-qty">
              {t('inventory.stockCount.column.variance')}
            </th>
            <th scope="col" className="lq-qty">
              {t('inventory.stockCount.column.reserved')}
            </th>
            <th scope="col">{t('inventory.stockCount.column.note')}</th>
          </tr>
        </thead>
        <tbody>
          {pageLines.map((line) => (
            <ReviewRow key={line.countLineId} line={line} />
          ))}
        </tbody>
      </table>
      <CountLinesPager
        page={current}
        pageCount={pageCount}
        from={from}
        shown={pageLines.length}
        total={lines.length}
        onPage={onPage}
      />
    </>
  );
}

interface CountReviewBodyProps {
  api: StockCountApi;
  review: StockCountReview;
  canPost: boolean;
  movementHref?: (movementId: string) => string;
  onChanged: () => void;
}

function CountReviewBody({ api, review, canPost, movementHref, onChanged }: CountReviewBodyProps) {
  const t = useMessages();
  const [page, setPage] = useState(0);
  const posting = useCountPost({
    api,
    review,
    canPost: canPost && review.state === 'review',
    onPosted: onChanged,
  });

  const toolbar =
    review.state === 'review' && canPost ? (
      <Button primary busy={posting.isPosting} onClick={() => void posting.post()}>
        {t('inventory.stockCount.post')}
      </Button>
    ) : null;

  return (
    <>
      <ReviewSummary review={review} />
      <PostedAdjustments movementIds={review.postedMovementIds} movementHref={movementHref} />
      {posting.failure === null ? null : <InlineAlert tone="error" title={posting.failure} />}
      <PlanTableCard label={t('inventory.stockCount.review.table')} toolbar={toolbar}>
        <ReviewTable lines={review.lines} page={page} onPage={setPage} />
      </PlanTableCard>
    </>
  );
}

export interface CountReviewSectionProps {
  api: StockCountApi;
  stockCountId: string;
  reloadToken: number;
  canPost: boolean;
  movementHref?: (movementId: string) => string;
  onChanged: () => void;
}

/** Expected, counted and variance lines, then post or read posted adjustment links. */
export function CountReviewSection({
  api,
  stockCountId,
  reloadToken,
  canPost,
  movementHref,
  onChanged,
}: CountReviewSectionProps) {
  const [retryToken, setRetryToken] = useState(0);
  const load = useCallback(async () => {
    void reloadToken;
    void retryToken;
    return api.review(stockCountId);
  }, [api, reloadToken, retryToken, stockCountId]);
  const state = useLoaded(load);

  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return (
      <ErrorState
        titleKey="inventory.stockCount.review.error.load"
        onRetry={() => {
          setRetryToken((token) => token + 1);
        }}
      />
    );
  }
  return (
    <CountReviewBody
      api={api}
      review={state.value}
      canPost={canPost}
      movementHref={movementHref}
      onChanged={onChanged}
    />
  );
}
