import type { ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingState, type PagedState } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

export interface ListRowsProps<Row> {
  state: PagedState<Row>;
  words: { error: MessageKey; empty: MessageKey; emptyFiltered: MessageKey };
  isFiltered: boolean;
  onClearFilters: () => void;
  onRetry: () => void;
  children: (rows: readonly Row[]) => ReactNode;
}

/** The rows of a list, or why there are none. */
export function ListRows<Row>(props: ListRowsProps<Row>) {
  const { state, words, isFiltered, onClearFilters, onRetry, children } = props;
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey={words.error} onRetry={onRetry} />;
  }
  if (state.rows.length > 0) {
    return <>{children(state.rows)}</>;
  }
  if (isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey={words.emptyFiltered}
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  return <EmptyState kind="nothing-yet" titleKey={words.empty} />;
}
