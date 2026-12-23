import { FormDialog, InlineAlert, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  useCancelDispatch,
  type CancelDispatchApi,
  type CancelTarget,
} from './use-cancel-dispatch';

export interface DispatchCancelDialogProps {
  api: CancelDispatchApi;
  target: CancelTarget & { number: string };
  onCancelled: () => void;
  onMovedOn: (words: string) => void;
  onClose: () => void;
}

/** Asks for the reason, then cancels the ready dispatch. A refusal stays in the dialog, unless the dispatch is no longer ready. */
export function DispatchCancelDialog({
  api,
  target,
  onCancelled,
  onMovedOn,
  onClose,
}: DispatchCancelDialogProps) {
  const t = useMessages();
  const cancel = useCancelDispatch({ api, target, onCancelled, onMovedOn });
  return (
    <FormDialog
      open
      title={t('shipping.cancel.title', { number: target.number })}
      cancelLabel={t('shipping.cancel.keep')}
      confirmLabel={t('shipping.cancel.confirm')}
      confirmDanger
      confirmDisabled={cancel.reason.trim() === ''}
      busy={cancel.isBusy}
      onConfirm={() => {
        void cancel.confirm().then((isCancelled) => {
          if (isCancelled) {
            onClose();
          }
        });
      }}
      onCancel={() => {
        // Closing with an unknown result would let a reopened dialog mint a new command id.
        if (!cancel.isLocked) {
          onClose();
        }
      }}
    >
      <p>{t('shipping.cancel.body')}</p>
      {cancel.failure === null ? null : <InlineAlert tone="error" title={cancel.failure} />}
      <TextField
        labelKey="shipping.cancel.reason"
        name="reason"
        required
        value={cancel.reason}
        disabled={cancel.isLocked}
        onChange={cancel.setReason}
      />
    </FormDialog>
  );
}
