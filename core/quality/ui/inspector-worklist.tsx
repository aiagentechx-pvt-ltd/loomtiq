import { useState } from 'react';
import type { WorklistRow } from '@loomtiq/contracts';
import { Board, EmptyState, InlineAlert, type SelectOption } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { MoveToInspectionDialog } from './move-to-inspection-dialog';
import type { QualityReadApi } from './quality-read-api';
import { WorklistColumn } from './worklist-column';
import { noWorklistFilters, WorklistFilters, type WorklistFilterValues } from './worklist-filters';
import { WorklistHeaderActions, type WorklistScope } from './worklist-header-actions';
import { boardStates, hasFilter } from './worklist-query';
import { countOf, tileFigure, type CountsByState } from './worklist-tile-figures';
import { WorklistTiles } from './worklist-tiles';

export interface InspectorWorklistProps {
  api: QualityReadApi;
  /** The host decides what opening a request does. */
  onOpenRequest: (row: WorklistRow) => void;
  /** The user holds `quality.inspection-move.save`. */
  canMove?: boolean;
  /** The user may open a request to decide it; without it no card offers Decide. */
  canDecide?: boolean;
  /** The quality places of the branch. The host loads them, as the read contract has no location list. */
  inspectionPlaces?: readonly SelectOption<string>[];
}

const worklistCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

/** The row being moved, and the reload that follows a move: the card changes place and may change column. */
function useMove(setCounts: (counts: CountsByState) => void) {
  const [movingRow, setMovingRow] = useState<WorklistRow | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  return {
    movingRow,
    startMove: setMovingRow,
    cancelMove: () => {
      setMovingRow(null);
    },
    loadCount,
    finishMove: () => {
      setMovingRow(null);
      setCounts([]);
      setLoadCount((count) => count + 1);
    },
  };
}

interface MoveSlotProps {
  move: ReturnType<typeof useMove>;
  api: QualityReadApi;
  inspectionPlaces: readonly SelectOption<string>[];
}

/** The move dialog, open while a row is being moved. */
function MoveSlot({ move, api, inspectionPlaces }: MoveSlotProps) {
  if (move.movingRow === null) {
    return null;
  }
  return (
    <MoveToInspectionDialog
      api={api}
      row={move.movingRow}
      inspectionPlaces={inspectionPlaces}
      onClose={move.cancelMove}
      onMoved={move.finishMove}
    />
  );
}

interface TeamBoardProps extends Pick<InspectorWorklistProps, 'api' | 'onOpenRequest'> {
  canMove: boolean;
  canDecide: boolean;
  filters: WorklistFilterValues;
  onFilters: (filters: WorklistFilterValues) => void;
  counts: CountsByState;
  onCounts: (counts: CountsByState) => void;
  move: ReturnType<typeof useMove>;
}

/** The filters, the no-standard alert and the four columns, or the empty state that replaces them. */
function TeamBoard({
  api,
  onOpenRequest,
  canMove,
  canDecide,
  filters,
  onFilters,
  counts,
  onCounts,
  move,
}: TeamBoardProps) {
  const t = useMessages();
  const noStandardCount = countOf(counts, 'needs_standard') ?? 0;
  const isBoardEmpty =
    counts.length > 0 && boardStates.every((state) => countOf(counts, state) === 0);
  return (
    <>
      <WorklistFilters values={filters} onChange={onFilters} />
      {noStandardCount > 0 ? (
        <InlineAlert tone="info" title={t('quality.noStandardAlert', { count: noStandardCount })} />
      ) : null}
      {isBoardEmpty && hasFilter(filters) ? (
        <EmptyState
          kind="no-match"
          titleKey="quality.empty"
          actionKey="list.clearFilters"
          onAction={() => {
            onFilters(noWorklistFilters);
          }}
        />
      ) : null}
      {isBoardEmpty && !hasFilter(filters) ? (
        <EmptyState kind="nothing-yet" titleKey="quality.empty" />
      ) : null}
      {isBoardEmpty ? null : (
        <>
          <h2 className="lq-sr-only">{t('quality.board.heading')}</h2>
          <Board>
            {boardStates.map((state) => (
              <WorklistColumn
                key={`${state}-${String(move.loadCount)}`}
                api={api}
                state={state}
                filters={filters}
                count={countOf(counts, state)}
                onCounts={onCounts}
                onOpenRequest={onOpenRequest}
                canMove={canMove}
                onMove={move.startMove}
                canDecide={canDecide}
              />
            ))}
          </Board>
        </>
      )}
    </>
  );
}

/** The requests waiting for inspection or a decision, one column per state. Reads only. */
export function InspectorWorklist({
  api,
  onOpenRequest,
  canMove = false,
  canDecide = false,
  inspectionPlaces = [],
}: InspectorWorklistProps) {
  const t = useMessages();
  const [scope, setScope] = useState<WorklistScope>('team');
  const [filters, setFilters] = useState<WorklistFilterValues>(noWorklistFilters);
  const [counts, setCounts] = useState<CountsByState>([]);
  const move = useMove(setCounts);

  function changeFilters(next: WorklistFilterValues) {
    setCounts([]);
    setFilters(next);
  }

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
      {/* A Team read still running when My work is chosen may report its counts after the switch. */}
      <WorklistTiles
        awaitingDecision={tileFigure(scope === 'team' ? counts : [], 'awaiting_decision')}
      />
      {scope === 'mine' ? (
        <EmptyState kind="nothing-yet" titleKey="quality.scope.mineEmpty" />
      ) : (
        <TeamBoard
          api={api}
          onOpenRequest={onOpenRequest}
          canMove={canMove}
          canDecide={canDecide}
          filters={filters}
          onFilters={changeFilters}
          counts={counts}
          onCounts={setCounts}
          move={move}
        />
      )}
      <MoveSlot move={move} api={api} inspectionPlaces={inspectionPlaces} />
    </PageFrame>
  );
}
