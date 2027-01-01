import { useCallback, useState } from 'react';
import { inventoryReadLimits, type MovementSummary } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  MainAside,
  PlanTableCard,
  StatusChip,
  textOrDash,
  usePagedLoad,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import {
  MovementListActionsPanel,
  type MovementListActions,
  type MovementListFilter,
} from './movement-list-actions';
import { MovementPanel } from './movement-panel';
import { MovementTabs } from './movement-tabs';
import { useMovementTypeWords } from './use-movement-type-words';

export interface MovementListProps {
  api: InventoryReadApi;
  /** The page of one movement; the host owns routes. */
  movementHref: (movementId: string) => string;
  /** Starts a transfer or a return and filters the list. Without it the list is read only. */
  actions?: MovementListActions;
  /** Seeds the type and date once, from the address. */
  initialFilter?: MovementListFilter;
}

export type { MovementListActions, MovementListFilter };

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }];

interface MovementTableProps {
  rows: readonly MovementSummary[];
  movementHref: (movementId: string) => string;
  /** The movement shown in the panel beside the table, if any. */
  chosenId: string | null;
  onChoose: (movementId: string) => void;
}

function MovementTable({ rows, movementHref, chosenId, onChoose }: MovementTableProps) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const movementTypeWords = useMovementTypeWords();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.movementList.title')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.movementList.column.postedAt')}</th>
          <th scope="col">{t('inventory.movementList.column.type')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.movementList.column.lines')}
          </th>
          <th scope="col">{t('inventory.movementList.column.document')}</th>
          <th scope="col">{t('inventory.movementList.column.postedBy')}</th>
          <th scope="col">{t('inventory.movementList.column.reversal')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.movementId} aria-selected={row.movementId === chosenId ? true : undefined}>
            <td>
              <a className="lq-code-link" href={movementHref(row.movementId)}>
                {formatDateTime(row.postedAt)}
              </a>
            </td>
            <td>
              <button
                type="button"
                className="lq-code-link"
                aria-label={t('inventory.movementList.choose', {
                  type: movementTypeWords(row.movementType),
                  when: formatDateTime(row.postedAt),
                })}
                onClick={() => onChoose(row.movementId)}
              >
                <StatusChip tone="neutral">{movementTypeWords(row.movementType)}</StatusChip>
              </button>
            </td>
            <td className="lq-qty">{row.lineCount}</td>
            <td>{textOrDash(row.sourceDocument?.code)}</td>
            <td>{row.postedBy.name}</td>
            <td>
              {row.reversalOf === null ? null : (
                <StatusChip tone="warning">{t('inventory.movementList.reversal')}</StatusChip>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MovementResults({
  state,
  onRetry,
  ...table
}: Omit<MovementTableProps, 'rows'> & {
  state: PagedState<MovementSummary>;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.movementList.error" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.movementList.empty" />;
  }
  return <MovementTable rows={state.rows} {...table} />;
}

/**
 * Posted movements, newest first as the API returns them. A row's type shows it in the panel beside
 * the list; its Posted time opens its own page.
 */
export function MovementList({ api, movementHref, actions, initialFilter }: MovementListProps) {
  const t = useMessages();
  const [filter, setFilter] = useState<MovementListFilter>(initialFilter ?? {});
  const [reload, setReload] = useState(0);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => {
      void reload;
      return api.movements({
        pageSize: inventoryReadLimits.pageSizeDefault,
        ...filter,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
    },
    [api, filter, reload],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const hasMore = state.kind === 'ready' && state.nextPageToken !== null;
  return (
    <PageFrame crumbs={crumbs} titleKey="inventory.movementList.title">
      {actions === undefined ? null : (
        <MovementListActionsPanel
          api={api}
          actions={actions}
          filter={filter}
          onFilter={setFilter}
          onPosted={() => setReload((count) => count + 1)}
        />
      )}
      <MovementTabs />
      <MainAside
        main={
          <PlanTableCard
            label={t('inventory.movementList.title')}
            footer={
              hasMore ? (
                <LoadMore
                  nextPageToken={state.nextPageToken}
                  isLoadingMore={state.isLoadingMore}
                  hasFailed={state.hasLoadMoreFailed}
                  onLoadMore={loadMore}
                />
              ) : undefined
            }
          >
            <MovementResults
              state={state}
              movementHref={movementHref}
              chosenId={chosenId}
              onChoose={setChosenId}
              onRetry={retry}
            />
          </PlanTableCard>
        }
        aside={<MovementPanel api={api} movementId={chosenId} />}
      />
    </PageFrame>
  );
}
