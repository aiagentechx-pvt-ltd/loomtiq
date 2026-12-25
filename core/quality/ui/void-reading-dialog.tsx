import { useState } from 'react';
import { FormDialog, InlineAlert, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface VoidReadingDialogProps {
  /** What was measured, in the standard's words. */
  characteristicLabel: string;
  isBusy: boolean;
  /** Answers null when the reading is voided, or the sentence to show. */
  onVoid: (reason: string) => Promise<string | null>;
  onClose: () => void;
}

/** Asks why a recorded reading is voided. A refusal shows here and the dialog stays open. */
export function VoidReadingDialog({
  characteristicLabel,
  isBusy,
  onVoid,
  onClose,
}: VoidReadingDialogProps) {
  const t = useMessages();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const trimmedReason = reason.trim();

  async function confirm() {
    const refusal = await onVoid(trimmedReason);
    setProblem(refusal);
    if (refusal === null) onClose();
  }

  return (
    <FormDialog
      open
      title={t('inspection.characteristics.void.title', { label: characteristicLabel })}
      confirmLabel={t('inspection.characteristics.void.confirm')}
      confirmDisabled={trimmedReason === ''}
      busy={isBusy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      {problem === null ? null : <InlineAlert tone="error" title={problem} />}
      <TextField
        labelKey="inspection.characteristics.void.reason"
        name="reason"
        value={reason}
        required
        onChange={setReason}
      />
    </FormDialog>
  );
}
