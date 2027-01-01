import type { ReactNode } from 'react';
import type { MovementLine, MovementView } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  FactList,
  LoadingState,
  LoadMore,
  PlanTableCard,
  quantityText,
  StatusChip,
  textOrDash,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { useMovement } from './use-movement';
import { useMovementTypeWords } from './use-movement-type-words';

export interface MovementScreenProps {
  api: InventoryReadApi;
  movementId: string;
  /** The movements list; the host owns routes. */
  listHref: string;
}

export function MovementFacts({ movement }: { movement: MovementView }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <FactList
      entries={[
        {
          key: 'postedAt',
          label: t('inventory.movement.postedAt'),
          value: formatDateTime(movement.postedAt),
        },
        {
          key: 'businessDate',
          label: t('inventory.movement.businessDate'),
          value: movement.businessDate,
        },
        { key: 'postedBy', label: t('inventory.movement.postedBy'), value: movement.postedBy.name },
        { key: 'reason', label: t('inventory.movement.reason'), value: movement.reasonCode },
        {
          key: 'document',
          label: t('inventory.movement.document'),
          value: movement.sourceDocument?.code,
        },
        { key: 'note', label: t('inventory.movement.note'), value: movement.note, wide: true },
      ]}
    />
  );
}

function MovementLinesTable({ lines }: { lines: readonly MovementLine[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.movement.lines')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.movement.line')}</th>
          <th scope="col">{t('inventory.movement.item')}</th>
          <th scope="col">{t('inventory.movement.variant')}</th>
          <th scope="col">{t('inventory.movement.from')}</th>
          <th scope="col">{t('inventory.movement.to')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.movement.quantity')}
          </th>
          <th scope="col" className="lq-qty">
            {t('inventory.movement.baseQuantity')}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.lineId}>
            <td>{line.lineNumber}</td>
            <td>{`${line.item.code} ${line.item.name}`}</td>
            <td>{textOrDash(line.variant?.code)}</td>
            <td>{line.from.code}</td>
            <td>{line.to.code}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
            <td className="lq-qty">{quantityText(line.baseQuantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MovementFrame({ listHref, children }: { listHref: string; children: ReactNode }) {
  const t = useMessages();
  const crumbs: Crumb[] = [
    { labelKey: 'nav.inventory' },
    { label: t('inventory.movement.toList'), href: listHref },
    // The page itself is the last crumb, so the list crumb before it is a link back.
    { labelKey: 'inventory.movement.title' },
  ];
  return (
    <PageFrame crumbs={crumbs} titleKey="inventory.movement.title">
      {children}
    </PageFrame>
  );
}

/** One posted movement: its facts and its lines, with more lines loaded on request. */
export function MovementScreen({ api, movementId, listHref }: MovementScreenProps) {
  const t = useMessages();
  const movementTypeWords = useMovementTypeWords();
  const { state, loadMore, retry } = useMovement(api, movementId);

  if (state.kind === 'loading') {
    return (
      <MovementFrame listHref={listHref}>
        <LoadingState />
      </MovementFrame>
    );
  }
  if (state.kind === 'failed') {
    return (
      <MovementFrame listHref={listHref}>
        <ErrorState titleKey="inventory.movement.error" onRetry={retry} />
      </MovementFrame>
    );
  }
  if (state.kind === 'not-found') {
    return (
      <MovementFrame listHref={listHref}>
        <EmptyState kind="no-match" titleKey="inventory.movement.notFound" />
      </MovementFrame>
    );
  }
  const { movement } = state;
  return (
    <MovementFrame listHref={listHref}>
      <section className="lq-section-card" aria-label={t('inventory.movement.title')}>
        <div className="lq-section-card-body">
          <div className="lq-heading-row">
            <StatusChip tone="neutral">{movementTypeWords(movement.movementType)}</StatusChip>
            {movement.reversalOf === null ? null : (
              <StatusChip tone="warning">{t('inventory.movement.reversal')}</StatusChip>
            )}
          </div>
          <MovementFacts movement={movement} />
          <PlanTableCard
            label={t('inventory.movement.lines')}
            footer={
              state.nextPageToken === null ? undefined : (
                <LoadMore
                  nextPageToken={state.nextPageToken}
                  isLoadingMore={state.isLoadingMore}
                  hasFailed={state.hasLoadMoreFailed}
                  onLoadMore={loadMore}
                />
              )
            }
          >
            <MovementLinesTable lines={state.lines} />
          </PlanTableCard>
        </div>
      </section>
    </MovementFrame>
  );
}
