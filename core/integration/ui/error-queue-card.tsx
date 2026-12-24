import { useId } from 'react';
import { integrationOperationLimits, type DeliveryRow } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
  PlanTableCard,
  SectionCard,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ClosingDelivery } from './close-delivery-dialog';
import { pickHintOf, retryCommandOf } from './delivery-actions';
import { ErrorQueueTable } from './error-queue-table';
import { countText } from './integration-words';
import type { DeliveryCommands } from './use-delivery-commands';
import type { ErrorQueueState } from './use-error-queue';

export interface ErrorQueueCardProps {
  queue: ErrorQueueState;
  commands: DeliveryCommands;
  /** Without it the queue only shows the documents. */
  canAct: boolean;
  openedId: string | undefined;
  onOpen: (delivery: DeliveryRow) => void;
  onAskToClose: (closing: ClosingDelivery) => void;
}

function QueueActions({
  picked,
  commands,
  onAskToClose,
}: Pick<ErrorQueueCardProps, 'commands' | 'onAskToClose'> & { picked: readonly DeliveryRow[] }) {
  const t = useMessages();
  const hintId = useId();
  const hint = pickHintOf(picked.length);
  const describedBy = hint === null ? undefined : hintId;
  const onlyPicked = picked.length === 1 ? picked[0] : undefined;

  function closeButton(kind: ClosingDelivery['kind'], label: string) {
    return (
      <Button
        disabled={commands.isLocked || onlyPicked === undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (onlyPicked !== undefined) {
            onAskToClose({ kind, delivery: onlyPicked });
          }
        }}
      >
        {label}
      </Button>
    );
  }

  return (
    <div className="lq-page-actions">
      {hint === null ? null : (
        <span id={hintId} className="lq-section-note">
          {t(`integration.runs.hint.${hint}`, { limit: integrationOperationLimits.retryIdsMax })}
        </span>
      )}
      {closeButton('markPosted', t('integration.runs.markPosted'))}
      {closeButton('ignore', t('integration.runs.ignore'))}
      <Button
        primary
        disabled={commands.isLocked || hint === 'pick' || hint === 'tooMany'}
        aria-describedby={describedBy}
        onClick={() => void commands.run(retryCommandOf(picked, t))}
      >
        {t('integration.runs.retry', { count: countText(picked.length) })}
      </Button>
    </div>
  );
}

/** What stopped, or waits for a person, with the actions on the documents picked. */
export function ErrorQueueCard({
  queue,
  commands,
  canAct,
  openedId,
  onOpen,
  onAskToClose,
}: ErrorQueueCardProps) {
  const t = useMessages();
  const { state, openCount } = queue;
  const rows = state.kind === 'ready' ? state.rows : [];
  const hasNextPage = state.kind === 'ready' && state.nextPageToken !== null;
  return (
    <SectionCard
      title={
        openCount === null
          ? t('integration.runs.queue')
          : t('integration.runs.queueCount', { count: countText(openCount) })
      }
      headerEnd={
        canAct && rows.length > 0 ? (
          <QueueActions picked={queue.picked} commands={commands} onAskToClose={onAskToClose} />
        ) : undefined
      }
    >
      {state.kind === 'loading' ? <LoadingState variant="table" /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="integration.runs.queueFailed" onRetry={queue.reload} />
      ) : null}
      {state.kind === 'ready' && rows.length === 0 ? (
        <EmptyState kind="all-done" titleKey="integration.runs.queueEmpty" compact />
      ) : null}
      {rows.length > 0 ? (
        <PlanTableCard
          label={t('integration.runs.queueTable')}
          footer={
            hasNextPage ? <PagedLoadMore state={state} onLoadMore={queue.loadMore} /> : undefined
          }
        >
          <ErrorQueueTable
            rows={rows}
            picked={canAct ? new Set(queue.picked.map(({ deliveryId }) => deliveryId)) : null}
            isLocked={commands.isLocked}
            openedId={openedId}
            onOpen={onOpen}
            onPick={queue.pick}
          />
        </PlanTableCard>
      ) : null}
    </SectionCard>
  );
}
