import type { ReactNode } from 'react';
import type { MovementLine, MovementView } from '@loomtiq/contracts';
import {
  DisabledReason,
  EmptyState,
  ErrorState,
  FactList,
  LoadingState,
  LoadMore,
  PlanTableCard,
  quantityText,
  SectionCard,
  Stack,
  StatusChip,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { MovementFacts } from './movement-screen';
import { useMovement } from './use-movement';
import { useMovementTypeWords } from './use-movement-type-words';

function PanelLinesTable({ lines }: { lines: readonly MovementLine[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.movement.lines')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.movement.item')}</th>
          <th scope="col">{t('inventory.movementList.panel.fromTo')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.movement.quantity')}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.lineId}>
            <td>{`${line.item.code} ${line.item.name}`}</td>
            <td>{`${line.from.code} → ${line.to.code}`}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Value and approval path, which the mockup draws but the server does not give yet. */
function NotBuiltParts() {
  const t = useMessages();
  return (
    <>
      <FactList
        entries={[
          {
            key: 'value',
            label: t('inventory.movementList.panel.value'),
            value: t('inventory.movementList.panel.value.reason'),
          },
          {
            key: 'approvalPath',
            label: t('inventory.movementList.panel.approvalPath'),
            value: t('inventory.movementList.needsApproval.reason'),
          },
        ]}
      />
      <div className="lq-actions">
        <DisabledReason danger reason={t('inventory.movementList.panel.reject.reason')}>
          {t('inventory.movementList.panel.reject')}
        </DisabledReason>
        <DisabledReason primary reason={t('inventory.movementList.panel.approve.reason')}>
          {t('inventory.movementList.panel.approve')}
        </DisabledReason>
      </div>
    </>
  );
}

function PanelBody({
  movement,
  lines,
  linesFooter,
}: {
  movement: MovementView;
  lines: readonly MovementLine[];
  linesFooter: ReactNode;
}) {
  const t = useMessages();
  return (
    <Stack gap="small">
      {movement.reversalOf === null ? null : (
        <StatusChip tone="warning">{t('inventory.movement.reversal')}</StatusChip>
      )}
      <MovementFacts movement={movement} />
      <PlanTableCard label={t('inventory.movement.lines')} footer={linesFooter}>
        <PanelLinesTable lines={lines} />
      </PlanTableCard>
      <NotBuiltParts />
    </Stack>
  );
}

function PanelNotice({ children }: { children: ReactNode }) {
  const t = useMessages();
  return <SectionCard title={t('inventory.movementList.panel.title')}>{children}</SectionCard>;
}

function ChosenMovement({ api, movementId }: { api: InventoryReadApi; movementId: string }) {
  const t = useMessages();
  const movementTypeWords = useMovementTypeWords();
  const { state, loadMore, retry } = useMovement(api, movementId);

  if (state.kind === 'loading') {
    return (
      <PanelNotice>
        <LoadingState />
      </PanelNotice>
    );
  }
  if (state.kind === 'failed') {
    return (
      <PanelNotice>
        <ErrorState titleKey="inventory.movement.error" onRetry={retry} />
      </PanelNotice>
    );
  }
  if (state.kind === 'not-found') {
    return (
      <PanelNotice>
        <EmptyState kind="no-match" titleKey="inventory.movement.notFound" />
      </PanelNotice>
    );
  }
  const { movement } = state;
  return (
    <SectionCard
      title={movementTypeWords(movement.movementType)}
      headerEnd={<StatusChip tone="success">{t('inventory.movementList.done')}</StatusChip>}
    >
      <PanelBody
        movement={movement}
        lines={state.lines}
        linesFooter={
          state.nextPageToken === null ? undefined : (
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              hasFailed={state.hasLoadMoreFailed}
              onLoadMore={loadMore}
            />
          )
        }
      />
    </SectionCard>
  );
}

/** The card beside the movements list: the chosen movement; before a choice, a hint. */
export function MovementPanel({
  api,
  movementId,
}: {
  api: InventoryReadApi;
  movementId: string | null;
}) {
  const t = useMessages();
  if (movementId === null) {
    return (
      <PanelNotice>
        <p className="lq-section-note">{t('inventory.movementList.panel.hint')}</p>
      </PanelNotice>
    );
  }
  // A new key starts the read of the newly chosen movement, never showing the last one's lines.
  return <ChosenMovement key={movementId} api={api} movementId={movementId} />;
}
