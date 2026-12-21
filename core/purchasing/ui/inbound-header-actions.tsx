import { Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface InboundHeaderActionsProps {
  /** Opens the packing list upload; without it the header offers no upload. */
  onUploadPackingList?: () => void;
}

/** The board's header actions: the upload, and the expected receipt that cannot be made here yet. */
export function InboundHeaderActions({ onUploadPackingList }: InboundHeaderActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      {onUploadPackingList ? (
        <Button onClick={onUploadPackingList}>{t('purchasing.packingListUpload.open')}</Button>
      ) : null}
      <DisabledReason primary reason={t('purchasing.newExpectedReceipt.reason')}>
        {t('purchasing.newExpectedReceipt')}
      </DisabledReason>
    </div>
  );
}
