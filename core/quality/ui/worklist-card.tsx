import type { WorklistRow } from '@loomtiq/contracts';
import { BoardCard, Button, DisabledReason, formatPlainDate, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RequestChips } from './request-chips';
import { worklistCardActions, type WorklistCardAction } from './worklist-card-actions';
import { worklistCardLines } from './worklist-card-lines';

export interface WorklistCardProps {
  row: WorklistRow;
  onOpenRequest: (row: WorklistRow) => void;
  /** The user holds `quality.inspection-move.save`. */
  canMove: boolean;
  onMove: (row: WorklistRow) => void;
  /** The user may open the request to decide it. */
  canDecide?: boolean;
}

interface CardActionButtonProps {
  action: WorklistCardAction;
  onMove: () => void;
  onDecide: () => void;
}

/** One action of a card: Start says why it is off, Move and Decide act. */
function CardActionButton({ action, onMove, onDecide }: CardActionButtonProps) {
  const t = useMessages();
  if (action.kind === 'start') {
    return (
      <DisabledReason primary reason={t('quality.card.startReason')}>
        {t('quality.card.start')}
      </DisabledReason>
    );
  }
  if (action.kind === 'decide') {
    return (
      <Button primary={action.primary} onClick={onDecide}>
        {t('quality.card.decide')}
      </Button>
    );
  }
  return (
    <Button kind="text" onClick={onMove}>
      {t('quality.move.action')}
    </Button>
  );
}

/** One request, with what the inspector needs to pick the next one. A missing value is left out. */
export function WorklistCard({
  row,
  onOpenRequest,
  canMove,
  onMove,
  canDecide = false,
}: WorklistCardProps) {
  const t = useMessages();
  const actions = worklistCardActions(row, { canMove, canDecide });
  const lines = worklistCardLines(row, t(`quality.kind.${row.kind}`)).map((line) => ({
    text: t(line.key, line.values),
    muted: line.muted,
  }));
  return (
    <BoardCard
      title={row.number}
      onOpen={() => {
        onOpenRequest(row);
      }}
      flags={
        <>
          <RequestChips row={row} />
          {row.dueDate === null ? null : (
            <StatusChip tone="neutral">
              {t('quality.card.due', { date: formatPlainDate(row.dueDate) })}
            </StatusChip>
          )}
        </>
      }
      lines={lines}
      actions={
        actions.length === 0 ? undefined : (
          <>
            {actions.map((action) => (
              <CardActionButton
                key={action.kind}
                action={action}
                onMove={() => {
                  onMove(row);
                }}
                onDecide={() => {
                  onOpenRequest(row);
                }}
              />
            ))}
          </>
        )
      }
    />
  );
}
