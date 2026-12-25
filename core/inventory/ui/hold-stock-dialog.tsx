import { useState } from 'react';
import { ErrorState, FormDialog, InlineAlert, LoadingState, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AmountToChange, freeAmountOf } from './amount-to-change';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';
import type { HoldReasonRead } from './use-hold-reasons';
import type { StockChanger } from './use-stock-change';

function ReasonField({
  reasons: { reasons, retry },
  reasonCode,
  isLocked,
  onChange,
}: {
  reasons: HoldReasonRead;
  reasonCode: string;
  isLocked: boolean;
  onChange: (reasonCode: string) => void;
}) {
  const t = useMessages();
  if (reasons.kind === 'loading') return <LoadingState />;
  if (reasons.kind === 'failed') {
    return <ErrorState titleKey="inventory.detail.hold.error.reasons" onRetry={retry} />;
  }
  if (reasons.value.reasons.length === 0) {
    return <InlineAlert tone="info" title={t('inventory.detail.hold.noReasons')} />;
  }
  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor="hold-stock-reason">
        {t('inventory.detail.hold.reasonLabel')}
      </label>
      <Select
        id="hold-stock-reason"
        aria-label={t('inventory.detail.hold.reasonLabel')}
        placeholder={t('inventory.detail.hold.chooseReason')}
        value={reasonCode === '' ? undefined : reasonCode}
        options={reasons.value.reasons.map(({ code, label }) => ({ value: code, label }))}
        disabled={isLocked}
        onChange={onChange}
      />
    </div>
  );
}

export interface HoldStockDialogProps {
  changer: StockChanger;
  action: 'hold' | 'release';
  stock: ChosenStock;
  reasons: HoldReasonRead;
}

/**
 * Puts the stock of one line on hold for a reason, or releases what a person held. While a sent
 * change has no answer the fields are locked, and the button sends the same one again.
 */
export function HoldStockDialog({ changer, action, stock, reasons }: HoldStockDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [enteredQuantity, setQuantity] = useState(() => freeAmountOf(line));
  const [reasonCode, setReasonCode] = useState('');
  const isLocked = changer.isBusy || changer.held !== null;
  const quantity = enteredQuantity.trim();
  return (
    <FormDialog
      open
      title={t(`inventory.detail.${action}.title`, { name: lineTitle(line) })}
      confirmLabel={t(`inventory.detail.${action}`)}
      confirmDisabled={action === 'hold' && reasonCode === ''}
      busy={changer.isBusy}
      onConfirm={() =>
        void changer.confirm(
          stock,
          action === 'hold' ? { action, quantity, reasonCode } : { action, quantity },
        )
      }
      onCancel={changer.close}
    >
      <Stack gap="small">
        {changer.outcome?.kind === 'failed' ? (
          <InlineAlert tone="error" title={changer.outcome.words} />
        ) : null}
        <AmountToChange
          action={action}
          stock={stock}
          quantity={enteredQuantity}
          isLocked={isLocked}
          onChange={setQuantity}
        />
        {action === 'hold' ? (
          <ReasonField
            reasons={reasons}
            reasonCode={reasonCode}
            isLocked={isLocked}
            onChange={setReasonCode}
          />
        ) : null}
      </Stack>
    </FormDialog>
  );
}
