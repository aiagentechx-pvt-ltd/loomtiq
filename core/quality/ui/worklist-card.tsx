import type { WorklistRow } from '@loomtiq/contracts';
import { BoardCard, Button, formatPlainDate, StackedMeter, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { furtherRound } from './follow-up-standard';
import type { QualityReadApi } from './quality-read-api';
import { RequestChips } from './request-chips';
import { useFollowedNumber } from './use-followed-number';
import { worklistCardActions, type WorklistCardAction } from './worklist-card-actions';
import { inspectionPercent, worklistCardLines } from './worklist-card-lines';

export interface WorklistCardProps {
  api: Pick<QualityReadApi, 'request'>;
  row: WorklistRow;
  onOpenRequest: (row: WorklistRow) => void;
  /** The user holds `quality.inspection-move.save`. */
  canMove: boolean;
  onMove: (row: WorklistRow) => void;
  /** The user may open the request to decide it. */
  canDecide?: boolean;
  /** The user holds `quality.inspection.save`. */
  canInspect?: boolean;
  /** The user holds `quality.request.edit`. */
  canAssign?: boolean;
  onStart: (row: WorklistRow) => void;
  onOpenInspection: (row: WorklistRow) => void;
  onAssign: (row: WorklistRow) => void;
}

interface CardActionButtonProps {
  action: WorklistCardAction;
  onStart: () => void;
  onContinue: () => void;
  onMove: () => void;
  onDecide: () => void;
  onAssign: () => void;
}

/** One action of a card. */
function CardActionButton({
  action,
  onStart,
  onContinue,
  onMove,
  onDecide,
  onAssign,
}: CardActionButtonProps) {
  const t = useMessages();
  if (action.kind === 'start') {
    return (
      <Button primary={action.primary} onClick={onStart}>
        {t('quality.card.start')}
      </Button>
    );
  }
  if (action.kind === 'continue') {
    return (
      <Button primary={action.primary} onClick={onContinue}>
        {t('quality.start.continue')}
      </Button>
    );
  }
  if (action.kind === 'decide') {
    return (
      <Button primary={action.primary} onClick={onDecide}>
        {t('quality.card.decide')}
      </Button>
    );
  }
  if (action.kind === 'assign') {
    return (
      <Button kind="text" onClick={onAssign}>
        {t('quality.assign.action')}
      </Button>
    );
  }
  return (
    <Button kind="text" onClick={onMove}>
      {t('quality.move.action')}
    </Button>
  );
}

/** The request's flags, its round, then its due date, in the card's title row. */
function CardFlags({ row }: { row: WorklistRow }) {
  const t = useMessages();
  const round = furtherRound(row);
  return (
    <>
      <RequestChips row={row} />
      {round === null ? null : (
        <StatusChip tone="info">{t('quality.worklist.round.chip', { round })}</StatusChip>
      )}
      {row.dueDate === null ? null : (
        <StatusChip tone="neutral">
          {t('quality.card.due', { date: formatPlainDate(row.dueDate) })}
        </StatusChip>
      )}
      {row.assignee ? (
        <StatusChip tone="neutral">
          {t('quality.card.assignee', { name: row.assignee.name })}
        </StatusChip>
      ) : null}
    </>
  );
}

/** How far the inspection has got, as a bar; the words are its accessible name. */
function InspectionProgressBar({ row }: { row: WorklistRow }) {
  const t = useMessages();
  const { inspection } = row;
  if (row.state !== 'in_progress' || inspection === undefined) {
    return null;
  }
  const label = t('quality.card.inspected', {
    finished: inspection.unitsFinished,
    total: inspection.unitsTotal,
  });
  return (
    <StackedMeter segments={[{ tone: 'blue', label, percent: inspectionPercent(inspection) }]} />
  );
}

interface CardActionsProps extends WorklistCardProps {
  actions: ReturnType<typeof worklistCardActions>;
}

/** The buttons a card offers, or nothing when it offers none. */
function CardActions({
  actions,
  row,
  onOpenRequest,
  onMove,
  onStart,
  onOpenInspection,
  onAssign,
}: CardActionsProps) {
  if (actions.length === 0) {
    return undefined;
  }
  return (
    <>
      {actions.map((action) => (
        <CardActionButton
          key={action.kind}
          action={action}
          onStart={() => {
            onStart(row);
          }}
          onContinue={() => {
            onOpenInspection(row);
          }}
          onMove={() => {
            onMove(row);
          }}
          onDecide={() => {
            onOpenRequest(row);
          }}
          onAssign={() => {
            onAssign(row);
          }}
        />
      ))}
    </>
  );
}

/** One request, with what the inspector needs to pick the next one. A missing value is left out. */
export function WorklistCard(props: WorklistCardProps) {
  const {
    api,
    row,
    onOpenRequest,
    canMove,
    canDecide = false,
    canInspect = false,
    canAssign = false,
  } = props;
  const t = useMessages();
  const actions = worklistCardActions(row, { canMove, canDecide, canInspect, canAssign });
  const followedNumber = useFollowedNumber(api, row);
  const kindText = t(`quality.kind.${row.kind}`);
  const lines = worklistCardLines(row, kindText, followedNumber).map((line) => ({
    text: t(line.key, line.values),
    muted: line.muted,
  }));
  return (
    <BoardCard
      title={row.number}
      onOpen={() => {
        onOpenRequest(row);
      }}
      flags={<CardFlags row={row} />}
      lines={lines}
      actions={<CardActions {...props} actions={actions} />}
    >
      <InspectionProgressBar row={row} />
    </BoardCard>
  );
}
