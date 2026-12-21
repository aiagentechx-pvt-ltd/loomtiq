import type { StockCountReview } from '@loomtiq/contracts';
import { Button, FormDialog, InlineAlert, Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { useState } from 'react';
import type { StockCountApi } from './stock-count-api';
import { stockCountCancelReasons, type StockCountCancelReason } from './stock-count-cancel-reasons';
import { useCancelCount } from './use-cancel-count';

const reasonLabelKey = {
  entered_in_error: 'inventory.stockCount.cancel.reason.enteredInError',
  recount_needed: 'inventory.stockCount.cancel.reason.recountNeeded',
  scope_wrong: 'inventory.stockCount.cancel.reason.scopeWrong',
} as const satisfies Record<StockCountCancelReason, MessageKey>;

export interface CancelCountButtonProps {
  api: StockCountApi;
  count: Pick<StockCountReview, 'stockCountId' | 'version' | 'state'>;
  canCancel: boolean;
  onCancelled: () => void;
}

function CancelCountDialog({
  api,
  count,
  onCancelled,
  onClose,
}: {
  api: StockCountApi;
  count: Pick<StockCountReview, 'stockCountId' | 'version'>;
  onCancelled: () => void;
  onClose: () => void;
}) {
  const t = useMessages();
  const cancel = useCancelCount({ api, count, onCancelled });
  const reasonOptions: SelectOption<StockCountCancelReason>[] = stockCountCancelReasons.map(
    (code) => ({
      value: code,
      label: t(reasonLabelKey[code]),
    }),
  );

  function closeUnlessBusy() {
    if (cancel.isBusy) {
      return;
    }
    onClose();
  }

  return (
    <FormDialog
      open
      title={t('inventory.stockCount.cancel.title')}
      confirmLabel={t('inventory.stockCount.cancel.confirm')}
      confirmDisabled={cancel.reason === ''}
      busy={cancel.isBusy}
      onConfirm={() => {
        void cancel.confirm().then((done) => {
          if (done) {
            onClose();
          }
        });
      }}
      onCancel={closeUnlessBusy}
    >
      {cancel.failure === null ? null : <InlineAlert tone="error" title={cancel.failure} />}
      <div className="lq-field">
        <span className="lq-field-label">{t('inventory.stockCount.cancel.reason')}</span>
        <Select
          aria-label={t('inventory.stockCount.cancel.reason')}
          value={cancel.reason === '' ? undefined : cancel.reason}
          options={reasonOptions}
          disabled={cancel.isLocked}
          onChange={(next) => {
            cancel.setReason(next);
          }}
        />
      </div>
    </FormDialog>
  );
}

/** Cancels a count in counting or review when the user holds cancel permission. */
export function CancelCountButton({ api, count, canCancel, onCancelled }: CancelCountButtonProps) {
  const t = useMessages();
  const [open, setOpen] = useState(false);

  if (!canCancel || (count.state !== 'counting' && count.state !== 'review')) {
    return null;
  }

  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('inventory.stockCount.cancel')}
      </Button>
      {open ? (
        <CancelCountDialog
          api={api}
          count={count}
          onCancelled={onCancelled}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
