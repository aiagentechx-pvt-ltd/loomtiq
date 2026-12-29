import { Button, DisabledReason, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface NewMovementMenuProps {
  canTransfer: boolean;
  canReturn: boolean;
  onBinTransfer: () => void;
  onReturn: () => void;
  onCycleCount: () => void;
}

/** Starts a movement the page can post, and names why the others wait. */
export function NewMovementMenu({
  canTransfer,
  canReturn,
  onBinTransfer,
  onReturn,
  onCycleCount,
}: NewMovementMenuProps) {
  const t = useMessages();
  return (
    <Stack gap="small">
      {canTransfer ? (
        <Button onClick={onBinTransfer}>{t('inventory.movementList.binTransfer')}</Button>
      ) : (
        <DisabledReason reason={t('inventory.movementList.binTransfer.reason')}>
          {t('inventory.movementList.binTransfer')}
        </DisabledReason>
      )}
      <DisabledReason reason={t('inventory.movementList.customerOrderTransfer.reason')}>
        {t('inventory.movementList.customerOrderTransfer')}
      </DisabledReason>
      <Button onClick={onCycleCount}>{t('inventory.movementList.cycleCount')}</Button>
      {canReturn ? (
        <Button onClick={onReturn}>{t('inventory.movementList.return')}</Button>
      ) : (
        <DisabledReason reason={t('inventory.movementList.return.reason')}>
          {t('inventory.movementList.return')}
        </DisabledReason>
      )}
      <DisabledReason reason={t('inventory.movementList.disposal.reason')}>
        {t('inventory.movementList.disposal')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.movementList.adjustment.reason')}>
        {t('inventory.movementList.adjustment')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.movementList.needsApproval.reason')}>
        {t('inventory.movementList.needsApproval')}
      </DisabledReason>
    </Stack>
  );
}
