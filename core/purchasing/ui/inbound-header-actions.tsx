import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface InboundHeaderActionsProps {
  /** Opens the packing list upload; without it the header offers no upload. */
  onUploadPackingList?: () => void;
  /** Opens the entry of a new expected receipt; without it the header does not offer one. */
  onNewExpectedReceipt?: () => void;
}

/** The board's header actions: the packing list upload and the new expected receipt. */
export function InboundHeaderActions({
  onUploadPackingList,
  onNewExpectedReceipt,
}: InboundHeaderActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      {onUploadPackingList ? (
        <Button onClick={onUploadPackingList}>{t('purchasing.packingListUpload.open')}</Button>
      ) : null}
      {onNewExpectedReceipt ? (
        <Button primary onClick={onNewExpectedReceipt}>
          {t('purchasing.newExpectedReceipt')}
        </Button>
      ) : null}
    </div>
  );
}
