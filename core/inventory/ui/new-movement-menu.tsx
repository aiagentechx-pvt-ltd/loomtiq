import type { ReactNode } from 'react';
import { Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface NewMovementMenuProps {
  canTransfer: boolean;
  canReturn: boolean;
  onBinTransfer: () => void;
  onReturn: () => void;
  onCycleCount: () => void;
}

function MenuItem({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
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
    <div className="lq-actions">
      <MenuItem>
        {canTransfer ? (
          <Button onClick={onBinTransfer}>{t('inventory.movementList.binTransfer')}</Button>
        ) : (
          <DisabledReason reason={t('inventory.movementList.binTransfer.reason')}>
            {t('inventory.movementList.binTransfer')}
          </DisabledReason>
        )}
      </MenuItem>
      <MenuItem>
        <DisabledReason reason={t('inventory.movementList.customerOrderTransfer.reason')}>
          {t('inventory.movementList.customerOrderTransfer')}
        </DisabledReason>
      </MenuItem>
      <MenuItem>
        <Button onClick={onCycleCount}>{t('inventory.movementList.cycleCount')}</Button>
      </MenuItem>
      <MenuItem>
        {canReturn ? (
          <Button onClick={onReturn}>{t('inventory.movementList.return')}</Button>
        ) : (
          <DisabledReason reason={t('inventory.movementList.return.reason')}>
            {t('inventory.movementList.return')}
          </DisabledReason>
        )}
      </MenuItem>
      <MenuItem>
        <DisabledReason reason={t('inventory.movementList.disposal.reason')}>
          {t('inventory.movementList.disposal')}
        </DisabledReason>
      </MenuItem>
      <MenuItem>
        <DisabledReason reason={t('inventory.movementList.adjustment.reason')}>
          {t('inventory.movementList.adjustment')}
        </DisabledReason>
      </MenuItem>
      <MenuItem>
        <DisabledReason reason={t('inventory.movementList.needsApproval.reason')}>
          {t('inventory.movementList.needsApproval')}
        </DisabledReason>
      </MenuItem>
    </div>
  );
}
