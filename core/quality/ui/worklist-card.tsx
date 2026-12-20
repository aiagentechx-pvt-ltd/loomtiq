import { movableRequestStates, type WorklistRow } from '@loomtiq/contracts';
import { BoardCard, Button, formatPlainDate, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RequestChips } from './request-chips';
import { worklistCardLines } from './worklist-card-lines';

export interface WorklistCardProps {
  row: WorklistRow;
  onOpenRequest: (row: WorklistRow) => void;
  /** The user holds `quality.inspection-move.save`. */
  canMove: boolean;
  onMove: (row: WorklistRow) => void;
}

/** One request, with what the inspector needs to pick the next one. A missing value is left out. */
export function WorklistCard({ row, onOpenRequest, canMove, onMove }: WorklistCardProps) {
  const t = useMessages();
  const canMoveRow = canMove && movableRequestStates.some((state) => state === row.state);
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
        canMoveRow && row.place ? (
          <Button
            kind="text"
            onClick={() => {
              onMove(row);
            }}
          >
            {t('quality.move.action')}
          </Button>
        ) : undefined
      }
    />
  );
}
