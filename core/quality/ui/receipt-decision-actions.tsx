import { useState } from 'react';
import type { WorklistRow } from '@loomtiq/contracts';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RecordReceiptResultDialog } from './record-receipt-result-dialog';
import { receiptFailed } from './receipt-failed';
import { ReceiptResultBanner } from './receipt-result-banner';
import { RejectReceiptDialog } from './reject-receipt-dialog';
import type { QualityDecisionApi } from './quality-read-api';

export interface ReceiptDecisionActionsProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  canDecide: boolean;
  onChanged: () => void;
}

type OpenDialog = 'record' | 'reject' | null;

/** The receipt banner, and Record receipt result or Reject whole receipt for a user who may save. */
export function ReceiptDecisionActions({
  api,
  row,
  canDecide,
  onChanged,
}: ReceiptDecisionActionsProps) {
  const t = useMessages();
  const [open, setOpen] = useState<OpenDialog>(null);
  const result = row.receiptResult;
  const hasResult = result !== undefined && result !== null;
  const receipt = row.receipt;
  const rejectAction =
    canDecide && receipt !== undefined && receiptFailed(row)
      ? {
          label: t('quality.receipt.reject.action'),
          onClick: () => setOpen('reject'),
          button: true,
        }
      : undefined;
  return (
    <>
      {hasResult ? <ReceiptResultBanner result={result} action={rejectAction} /> : null}
      {!hasResult && canDecide && receipt !== undefined ? (
        <div className="lq-page-actions">
          <Button onClick={() => setOpen('record')}>{t('quality.receipt.record.action')}</Button>
        </div>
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
      {open === 'reject' && receipt !== undefined ? (
        <RejectReceiptDialog
          api={api}
          receipt={receipt}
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
