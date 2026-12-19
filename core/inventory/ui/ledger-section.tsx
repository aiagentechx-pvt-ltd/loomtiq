import { useCallback } from 'react';
import { inventoryReadLimits, type LedgerRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  quantityText,
  StatusChip,
  textOrDash,
  usePagedLoad,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';

function LedgerTable({ rows }: { rows: readonly LedgerRow[] }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.ledger.title')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.ledger.postedAt')}</th>
          <th scope="col">{t('inventory.ledger.businessDate')}</th>
          <th scope="col">{t('inventory.ledger.movementType')}</th>
          <th scope="col">{t('inventory.ledger.route')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.ledger.quantity')}
          </th>
          <th scope="col">{t('inventory.ledger.reason')}</th>
          <th scope="col">{t('inventory.ledger.document')}</th>
          <th scope="col">{t('inventory.ledger.postedBy')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.movementId}>
            <td>{formatDateTime(row.postedAt)}</td>
            <td>{row.businessDate}</td>
            <td>
              {row.movementType}
              {row.reversalOf === null ? null : (
                <>
                  {' '}
                  <StatusChip tone="warning">{t('inventory.ledger.reversal')}</StatusChip>
                </>
              )}
            </td>
            <td>{`${row.from.code} → ${row.to.code}`}</td>
            <td className="lq-qty">{quantityText(row.quantity)}</td>
            <td>{textOrDash(row.reasonCode)}</td>
            <td>{textOrDash(row.sourceDocument?.code)}</td>
            <td>{row.postedBy.name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The movements of one stock key, newest first as the API returns them. */
export function LedgerSection({ api, stockKeyId }: { api: InventoryReadApi; stockKeyId: string }) {
  const t = useMessages();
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

  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.ledger.error" onRetry={retry} />;
  }
  return (
    <section className="lq-detail-section">
      <h3>{t('inventory.ledger.title')}</h3>
      {state.rows.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="inventory.ledger.empty" />
      ) : (
        <LedgerTable rows={state.rows} />
      )}
      <LoadMore
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        hasFailed={state.hasLoadMoreFailed}
        onLoadMore={loadMore}
      />
    </section>
  );
}
