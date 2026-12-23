import { useState } from 'react';
import { receiptFailVerdict, type WorklistRow } from '@loomtiq/contracts';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RecordReceiptResultDialog } from './record-receipt-result-dialog';
import { RejectReceiptDialog } from './reject-receipt-dialog';
import type { QualityDecisionApi } from './quality-read-api';

export interface ReceiptDecisionActionsProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  onChanged: () => void;
}

type OpenDialog = 'record' | 'reject' | null;

/** Record the receipt result or reject every undecided request of a failed receipt. */
export function ReceiptDecisionActions({
  api,
  row,
  canDecide,
  onChanged,
}: ReceiptDecisionActionsProps) {
  const t = useMessages();
  const [open, setOpen] = useState<OpenDialog>(null);
  if (!canDecide || row.receipt === undefined) {
    return null;
  }
  const hasResult = row.receiptResult !== undefined && row.receiptResult !== null;
  const failed = row.receiptResult?.verdict === receiptFailVerdict;
  return (
    <>
      {hasResult ? null : (
        <Button onClick={() => setOpen('record')}>{t('quality.receipt.record.action')}</Button>
      )}
      {failed ? (
        <Button onClick={() => setOpen('reject')}>{t('quality.receipt.reject.action')}</Button>
      ) : null}
      {open === 'record' ? (
        <RecordReceiptResultDialog
          api={api}
          row={row}
          onClose={() => setOpen(null)}
          onRecorded={() => {
            setOpen(null);
            onChanged();
          }}
        />
      ) : null}
      {open === 'reject' ? (
        <RejectReceiptDialog
          api={api}
          row={row}
          onClose={() => setOpen(null)}
          onRejected={() => {
            setOpen(null);
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}
