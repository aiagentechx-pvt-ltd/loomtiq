import { useState } from 'react';
import type { WorklistRow } from '@loomtiq/contracts';
import { Board, EmptyState, InlineAlert, type SelectOption } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { AssignRequestDialog } from './assign-request-dialog';
import { MoveToInspectionDialog } from './move-to-inspection-dialog';
import type { QualityInspectionApi } from './quality-inspection-api';
import type { QualityReadApi } from './quality-read-api';
import { StartInspectionDialog } from './start-inspection-dialog';
import { WorklistColumn } from './worklist-column';
import { noWorklistFilters, WorklistFilters, type WorklistFilterValues } from './worklist-filters';
import { WorklistHeaderActions, type WorklistScope } from './worklist-header-actions';
import { boardStates, hasFilter } from './worklist-query';
import { useStandardChoices, type StandardChoices } from './worklist-standards';
import { useWorklistSummary } from './worklist-summary';
import { countOf, type CountsByState } from './worklist-tile-figures';
import { WorklistTiles } from './worklist-tiles';

export interface InspectorWorklistProps {
  api: QualityReadApi;
  /** The host decides what opening a request does. */
  onOpenRequest: (row: WorklistRow) => void;
  /** The user holds `quality.inspection-move.save`. */
  canMove?: boolean;
  /** The user may open a request to decide it; without it no card offers Decide. */
  canDecide?: boolean;
  /** The user holds `quality.inspection.save`. Start and Continue also need `inspectionApi` and `onOpenInspection`. */
  canInspect?: boolean;
  /** The user holds `quality.request.edit`. */
  canAssign?: boolean;
  /** Opens the capture screen of an inspection that is under way. */
  onOpenInspection?: (row: WorklistRow) => void;
  /** Reads the standards and starts inspections. */
  inspectionApi?: Pick<QualityInspectionApi, 'setup' | 'run' | 'startInspection'>;
  /** The quality places of the branch. The host loads them, as the read contract has no location list. */
  inspectionPlaces?: readonly SelectOption<string>[];
}

const worklistCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

/** Stands in while inspection is off: no card offers Continue then. */
function ignoreOpen(): void {}

type CardDialog = { kind: 'move' | 'start' | 'assign'; row: WorklistRow };

/** The dialog open on a card, and the reload that follows: the card changes and may change column. */
function useCardDialog(setCounts: (counts: CountsByState) => void) {
  const [dialog, setDialog] = useState<CardDialog | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  return {
    dialog,
    startMove: (row: WorklistRow) => {
      setDialog({ kind: 'move', row });
    },
    startInspection: (row: WorklistRow) => {
      setDialog({ kind: 'start', row });
    },
    startAssign: (row: WorklistRow) => {
      setDialog({ kind: 'assign', row });
    },
    cancel: () => {
      setDialog(null);
    },
    loadCount,
    finish: () => {
      setDialog(null);
      setCounts([]);
      setLoadCount((count) => count + 1);
    },
    reload: () => {
      setCounts([]);
      setLoadCount((count) => count + 1);
    },
  };
}

/** The chosen filters; a new choice clears the counts, which the columns report again. */
function useBoardFilters(setCounts: (counts: CountsByState) => void) {
  const [filters, setFilters] = useState<WorklistFilterValues>(noWorklistFilters);
  return {
    filters,
    change: (next: WorklistFilterValues) => {
      setCounts([]);
      setFilters(next);
    },
  };
}

interface DialogSlotProps {
  cardDialog: ReturnType<typeof useCardDialog>;
  api: QualityReadApi;
  inspectionApi?: Pick<QualityInspectionApi, 'setup' | 'run' | 'startInspection'>;
  inspectionPlaces: readonly SelectOption<string>[];
}

/** The move or start dialog, open while a card has one. */
function DialogSlot({ cardDialog, api, inspectionApi, inspectionPlaces }: DialogSlotProps) {
  const { dialog } = cardDialog;
  if (dialog === null) {
    return null;
  }
  if (dialog.kind === 'start') {
    return inspectionApi ? (
      <StartInspectionDialog
        api={inspectionApi}
        row={dialog.row}
        onClose={cardDialog.cancel}
        onStarted={cardDialog.finish}
      />
    ) : null;
  }
  if (dialog.kind === 'assign') {
    return (
      <AssignRequestDialog
        api={api}
        row={dialog.row}
        onClose={cardDialog.cancel}
        onAssigned={cardDialog.finish}
        onConflict={cardDialog.reload}
      />
    );
  }
  return (
    <MoveToInspectionDialog
      api={api}
      row={dialog.row}
      inspectionPlaces={inspectionPlaces}
      onClose={cardDialog.cancel}
      onMoved={cardDialog.finish}
    />
  );
}

interface TeamBoardProps extends Pick<InspectorWorklistProps, 'api' | 'onOpenRequest'> {
  canMove: boolean;
  canDecide: boolean;
  canInspect: boolean;
  canAssign: boolean;
  mine: boolean;
  onOpenInspection: (row: WorklistRow) => void;
  filters: WorklistFilterValues;
  onFilters: (filters: WorklistFilterValues) => void;
  standards: StandardChoices;
  counts: CountsByState;
  onCounts: (counts: CountsByState) => void;
  cardDialog: ReturnType<typeof useCardDialog>;
}

interface EmptyBoardProps {
  filters: WorklistFilterValues;
  onFilters: (filters: WorklistFilterValues) => void;
}

/** Nothing matches the filters, or nothing is waiting at all. */
function EmptyBoard({ filters, onFilters }: EmptyBoardProps) {
  if (!hasFilter(filters)) {
    return <EmptyState kind="nothing-yet" titleKey="quality.empty" />;
  }
  return (
    <EmptyState
      kind="no-match"
      titleKey="quality.empty"
      actionKey="list.clearFilters"
      onAction={() => {
        onFilters(noWorklistFilters);
      }}
    />
  );
}

interface BoardColumnsProps extends TeamBoardProps {
  isBoardEmpty: boolean;
}

/** The four columns, or the empty state that replaces them. */
function BoardColumns({
  api,
  onOpenRequest,
  canMove,
  canDecide,
  canInspect,
  canAssign,
  mine,
  onOpenInspection,
  filters,
  onFilters,
  counts,
  onCounts,
  cardDialog,
  isBoardEmpty,
}: BoardColumnsProps) {
  const t = useMessages();
  if (isBoardEmpty && mine && !hasFilter(filters)) {
    return <EmptyState kind="nothing-yet" titleKey="quality.scope.mineEmpty" />;
  }
  if (isBoardEmpty) {
    return <EmptyBoard filters={filters} onFilters={onFilters} />;
  }
  return (
    <>
      <h2 className="lq-sr-only">{t('quality.board.heading')}</h2>
      <Board>
        {boardStates.map((state) => (
          <WorklistColumn
            key={`${state}-${mine ? 'mine' : 'team'}-${String(cardDialog.loadCount)}`}
            api={api}
            state={state}
            filters={filters}
            count={countOf(counts, state)}
            onCounts={onCounts}
            onOpenRequest={onOpenRequest}
            canMove={canMove}
            onMove={cardDialog.startMove}
            canDecide={canDecide}
            canInspect={canInspect}
            canAssign={canAssign}
            mine={mine}
            onStart={cardDialog.startInspection}
            onOpenInspection={onOpenInspection}
            onAssign={cardDialog.startAssign}
          />
        ))}
      </Board>
    </>
  );
}

/** The filters, the no-standard alert and the four columns, or the empty state that replaces them. */
function TeamBoard(props: TeamBoardProps) {
  const t = useMessages();
  const { filters, onFilters, standards, counts } = props;
  const noStandardCount = countOf(counts, 'needs_standard') ?? 0;
  const isBoardEmpty =
    counts.length > 0 && boardStates.every((state) => countOf(counts, state) === 0);
  return (
    <>
      <WorklistFilters values={filters} onChange={onFilters} standards={standards.choices} />
      {standards.failed ? (
        <InlineAlert tone="error" title={t('quality.filter.standardsError')} />
      ) : null}
      {noStandardCount > 0 ? (
        <InlineAlert tone="info" title={t('quality.noStandardAlert', { count: noStandardCount })} />
      ) : null}
      <BoardColumns {...props} isBoardEmpty={isBoardEmpty} />
    </>
  );
}

/** The requests waiting for inspection or a decision, one column per state. Reads only. */
export function InspectorWorklist({
  api,
  onOpenRequest,
  canMove = false,
  canDecide = false,
  canInspect = false,
  canAssign = false,
  onOpenInspection,
  inspectionApi,
  inspectionPlaces = [],
}: InspectorWorklistProps) {
  const t = useMessages();
  const [scope, setScope] = useState<WorklistScope>('team');
  const [counts, setCounts] = useState<CountsByState>([]);
  const cardDialog = useCardDialog(setCounts);
  const board = useBoardFilters(setCounts);
  const standards = useStandardChoices(inspectionApi);
  const figures = useWorklistSummary(api, cardDialog.loadCount);

  function changeScope(next: WorklistScope) {
    setCounts([]);
    setScope(next);
  }

  return (
    <PageFrame
      crumbs={worklistCrumbs}
      titleKey="quality.title"
      subtitle={t('quality.subtitle')}
      actions={<WorklistHeaderActions scope={scope} onScopeChange={changeScope} />}
    >
      <WorklistTiles awaitingDecision={countOf(counts, 'awaiting_decision')} {...figures} />
      <TeamBoard
        api={api}
        onOpenRequest={onOpenRequest}
        canMove={canMove}
        canDecide={canDecide}
        canInspect={canInspect && inspectionApi !== undefined && onOpenInspection !== undefined}
        canAssign={canAssign}
        mine={scope === 'mine'}
        onOpenInspection={onOpenInspection ?? ignoreOpen}
        filters={board.filters}
        onFilters={board.change}
        standards={standards}
        counts={counts}
        onCounts={setCounts}
        cardDialog={cardDialog}
      />
      <DialogSlot
        cardDialog={cardDialog}
        api={api}
        inspectionApi={inspectionApi}
        inspectionPlaces={inspectionPlaces}
      />
    </PageFrame>
  );
}
