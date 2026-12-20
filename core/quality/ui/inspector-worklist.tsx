import { useState } from 'react';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { Board, EmptyState, InlineAlert, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MoveToInspectionDialog } from './move-to-inspection-dialog';
import type { QualityReadApi } from './quality-read-api';
import { WorklistColumn } from './worklist-column';
import { noWorklistFilters, WorklistFilters, type WorklistFilterValues } from './worklist-filters';
import { boardStates, hasFilter } from './worklist-query';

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

type CountsByState = WorklistPage['countsByState'];

function countOf(counts: CountsByState, state: WorklistRow['state']): number | null {
  return counts.find((entry) => entry.state === state)?.count ?? null;
}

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

/** The requests waiting for inspection or a decision, one column per state. Reads only. */
export function InspectorWorklist({
  api,
  onOpenRequest,
  canMove = false,
  canDecide = false,
  inspectionPlaces = [],
}: InspectorWorklistProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<WorklistFilterValues>(noWorklistFilters);
  const [counts, setCounts] = useState<CountsByState>([]);
  const move = useMove(setCounts);
  const noStandardCount = countOf(counts, 'needs_standard') ?? 0;
  const isBoardEmpty =
    counts.length > 0 && boardStates.every((state) => countOf(counts, state) === 0);

  function changeFilters(next: WorklistFilterValues) {
    setCounts([]);
    setFilters(next);
  }

  return (
    <>
      <WorklistFilters values={filters} onChange={changeFilters} />
      {noStandardCount > 0 ? (
        <InlineAlert tone="info" title={t('quality.noStandardAlert', { count: noStandardCount })} />
      ) : null}
      {isBoardEmpty && hasFilter(filters) ? (
        <EmptyState
          kind="no-match"
          titleKey="quality.empty"
          actionKey="list.clearFilters"
          onAction={() => {
            changeFilters(noWorklistFilters);
          }}
        />
      ) : null}
      {isBoardEmpty && !hasFilter(filters) ? (
        <EmptyState kind="nothing-yet" titleKey="quality.empty" />
      ) : null}
      {isBoardEmpty ? null : (
        <Board>
          {boardStates.map((state) => (
            <WorklistColumn
              key={`${state}-${String(move.loadCount)}`}
              api={api}
              state={state}
              filters={filters}
              count={countOf(counts, state)}
              onCounts={setCounts}
              onOpenRequest={onOpenRequest}
              canMove={canMove}
              onMove={move.startMove}
              canDecide={canDecide}
            />
          ))}
        </Board>
      )}
      <MoveSlot move={move} api={api} inspectionPlaces={inspectionPlaces} />
    </>
  );
}
