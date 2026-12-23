import { useState } from 'react';
import { DispatchCancelDialog } from './dispatch-cancel-dialog';
import { DispatchDetailCard } from './dispatch-detail-card';
import type { DispatchRow } from './dispatch-filter';
import type { DispatchSheetApi } from './dispatch-sheet-facts';
import type { CancelDispatchApi } from './use-cancel-dispatch';
import type { RefusedCancel } from './use-refused-cancel';

export interface SelectedDispatchProps {
  api: DispatchSheetApi;
  row: DispatchRow;
  onOpen: (dispatchId: string) => void;
  /** Given only for a user who may cancel a ready dispatch. */
  cancelApi: CancelDispatchApi | undefined;
  onCancelled: () => void;
  /** Only when the dispatch is no longer ready; any other refusal stays in the dialog. */
  onMovedOn: (refused: RefusedCancel) => void;
}

/** The detail card of the selected row, and the dialog its Cancel action opens. */
export function SelectedDispatch({
  api,
  row,
  onOpen,
  cancelApi,
  onCancelled,
  onMovedOn,
}: SelectedDispatchProps) {
  const [cancelling, setCancelling] = useState<DispatchRow | null>(null);
  return (
    <>
      <DispatchDetailCard
        api={api}
        row={row}
        onOpen={onOpen}
        onCancel={cancelApi === undefined ? undefined : setCancelling}
      />
      {cancelApi !== undefined && cancelling !== null ? (
        <DispatchCancelDialog
          api={cancelApi}
          target={cancelling}
          onCancelled={onCancelled}
          onMovedOn={(words) => {
            setCancelling(null);
            onMovedOn({ number: cancelling.number, words });
          }}
          onClose={() => {
            setCancelling(null);
          }}
        />
      ) : null}
    </>
  );
}
