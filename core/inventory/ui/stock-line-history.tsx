import { useCallback } from 'react';
import { inventoryReadLimits, type LedgerRow } from '@loomtiq/contracts';
import {
  ActivityList,
  ErrorState,
  LoadingState,
  quantityText,
  SectionCard,
  usePagedLoad,
  type ActivityListRow,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import type { ReasonWords } from './use-hold-reasons';
import { useMovementTypeWords } from './use-movement-type-words';

const TEXT_SEPARATOR = ' · ';

/** One movement as a line of text: type, route, quantity and reason, then Reversal and the document. */
function historyText(
  row: LedgerRow,
  words: {
    reversal: string;
    reasonWords: ReasonWords;
    typeWords: (movementType: string) => string;
  },
): string {
  const parts = [
    words.typeWords(row.movementType),
    `${row.from.code} → ${row.to.code}`,
    quantityText(row.quantity),
  ];
  if (row.reasonCode !== null) {
    parts.push(words.reasonWords(row.reasonCode));
  }
  if (row.reversalOf !== null) {
    parts.push(words.reversal);
  }
  if (row.sourceDocument !== null) {
    parts.push(row.sourceDocument.code);
  }
  return parts.join(TEXT_SEPARATOR);
}

export interface StockLineHistoryProps {
  api: InventoryReadApi;
  stockKeyId: string;
  reasonWords: ReasonWords;
}

/** The movements of one stock key, newest first as the API returns them. */
export function StockLineHistory({ api, stockKeyId, reasonWords }: StockLineHistoryProps) {
  const t = useMessages();
  const typeWords = useMovementTypeWords();
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.ledger({
        stockKeyId,
        pageSize: inventoryReadLimits.pageSizeDefault,
        ...(pageToken === undefined ? {} : { pageToken }),
      }),
    [api, stockKeyId],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const title = t('inventory.history.title');

  if (state.kind === 'loading') {
    return (
      <SectionCard title={title} variant="inset">
        <LoadingState />
      </SectionCard>
    );
  }
  if (state.kind === 'failed') {
    return (
      <SectionCard title={title} variant="inset">
        <ErrorState titleKey="inventory.history.error" onRetry={retry} />
      </SectionCard>
    );
  }
  const words = { reversal: t('inventory.history.reversal'), reasonWords, typeWords };
  const rows: ActivityListRow[] = state.rows.map((row) => ({
    key: row.movementId,
    text: historyText(row, words),
    actor: row.postedBy.name,
    at: row.postedAt,
  }));
  return (
    <SectionCard title={title} variant="inset">
      <ActivityList
        rows={rows}
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        hasLoadMoreFailed={state.hasLoadMoreFailed}
        onLoadMore={loadMore}
      />
    </SectionCard>
  );
}
