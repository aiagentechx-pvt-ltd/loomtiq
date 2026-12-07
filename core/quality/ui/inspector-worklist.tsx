import { useState } from 'react';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { EmptyState, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { QualityReadApi } from './quality-read-api';
import { WorklistColumn } from './worklist-column';
import { noWorklistFilters, WorklistFilters, type WorklistFilterValues } from './worklist-filters';
import { boardStates, hasFilter } from './worklist-query';

export interface InspectorWorklistProps {
  api: QualityReadApi;
  /** The host decides what opening a request does. */
  onOpenRequest: (row: WorklistRow) => void;
}

type CountsByState = WorklistPage['countsByState'];

function countOf(counts: CountsByState, state: WorklistRow['state']): number | null {
  return counts.find((entry) => entry.state === state)?.count ?? null;
}

/** The requests waiting for inspection or a decision, one column per state. Reads only. */
export function InspectorWorklist({ api, onOpenRequest }: InspectorWorklistProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<WorklistFilterValues>(noWorklistFilters);
  const [counts, setCounts] = useState<CountsByState>([]);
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
        <div className="lq-kanban">
          {boardStates.map((state) => (
            <WorklistColumn
              key={state}
              api={api}
              state={state}
              filters={filters}
              count={countOf(counts, state)}
              onCounts={setCounts}
              onOpenRequest={onOpenRequest}
            />
          ))}
        </div>
      )}
    </>
  );
}
