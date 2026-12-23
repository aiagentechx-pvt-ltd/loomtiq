import { useState } from 'react';
import { DispatchCancelDialog } from './dispatch-cancel-dialog';
import { DispatchDetailCard } from './dispatch-detail-card';
import type { DispatchRow } from './dispatch-filter';
import type { DispatchSheetApi } from './dispatch-sheet-facts';
import type { CancelDispatchApi } from './use-cancel-dispatch';

export interface SelectedDispatchProps {
  api: DispatchSheetApi;
  row: DispatchRow;
  onOpen: (dispatchId: string) => void;
  /** Given only for a user who may cancel a ready dispatch. */
  cancelApi: CancelDispatchApi | undefined;
  onCancelled: () => void;
}

/** The detail card of the selected row, and the dialog its Cancel action opens. */
export function SelectedDispatch({
  api,
  row,
  onOpen,
  cancelApi,
  onCancelled,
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
          onClose={() => {
            setCancelling(null);
          }}
        />
      ) : null}
    </>
  );
}
