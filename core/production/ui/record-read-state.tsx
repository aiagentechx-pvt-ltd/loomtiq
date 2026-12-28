import { EmptyState, ErrorState, LoadingState } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { useRead } from './use-read';

export interface RecordReadStateProps {
  state: ReturnType<typeof useRead<unknown>>['state'];
  errorKey: MessageKey;
  notFoundKey: MessageKey;
  onRetry: () => void;
}

/** What a page shows while its one record is not there to show; nothing once it is. */
export function RecordReadState({ state, errorKey, notFoundKey, onRetry }: RecordReadStateProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={onRetry} />;
  }
  return state.value === null ? <EmptyState kind="no-match" titleKey={notFoundKey} /> : null;
}
