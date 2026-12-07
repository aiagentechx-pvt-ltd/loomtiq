import { Button, ConfirmDialog, InlineAlert, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface ReceivingActionsProps {
  busy: boolean;
  confirmedNumber: string | null;
  actionError: string | null;
  discardOpen: boolean;
  discardReason: string;
  /** Offers Reload beside the error, to open the draft another clerk started. */
  reloadable: boolean;
  onReload: () => void;
  onDiscardReason: (reason: string) => void;
  onSave: () => void;
  onConfirm: () => void;
  onAskDiscard: () => void;
  onCancelDiscard: () => void;
  onDiscard: () => void;
}

/** Save, confirm and discard for a goods receipt draft. One primary action. */
export function ReceivingActions({
  busy,
  confirmedNumber,
  actionError,
  discardOpen,
  discardReason,
  reloadable,
  onReload,
  onDiscardReason,
  onSave,
  onConfirm,
  onAskDiscard,
  onCancelDiscard,
  onDiscard,
}: ReceivingActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-sticky-actions">
      {confirmedNumber ? (
        <p role="status">{t('purchasing.receiving.confirmed', { number: confirmedNumber })}</p>
      ) : null}
      {actionError ? <InlineAlert tone="error" title={actionError} /> : null}
      {reloadable ? <Button onClick={onReload}>{t('purchasing.receiving.reload')}</Button> : null}
      <Button onClick={onSave} disabled={busy}>
        {t('purchasing.receiving.saveDraft')}
      </Button>
      <Button kind="text" onClick={onAskDiscard} disabled={busy || confirmedNumber !== null}>
        {t('purchasing.receiving.discard')}
      </Button>
      <Button primary onClick={onConfirm} disabled={busy || confirmedNumber !== null}>
        {t('purchasing.receiving.confirm')}
      </Button>
      <ConfirmDialog
        open={discardOpen}
        danger
        titleKey="purchasing.receiving.discardTitle"
        body={t('purchasing.receiving.discardBody')}
        confirmKey="purchasing.receiving.discard"
        onConfirm={onDiscard}
        onCancel={onCancelDiscard}
      >
        <TextField
          name="discardReason"
          labelKey="purchasing.receiving.discardReason"
          value={discardReason}
          onChange={onDiscardReason}
          required
        />
      </ConfirmDialog>
    </div>
  );
}
