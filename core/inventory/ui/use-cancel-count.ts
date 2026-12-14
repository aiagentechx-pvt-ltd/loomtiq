import { useState } from 'react';
import { cancelStockCountCommandSchema, type StockCountReview } from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';
import type { StockCountCancelReason } from './stock-count-cancel-reasons';

type Messages = ReturnType<typeof useMessages>;

function cancelFailureWords(error: unknown, t: Messages): string {
  if (!(error instanceof InventoryCommandFailure)) {
    return t('inventory.stockCount.error.send');
  }
  return error.message;
}

export interface UseCancelCountOptions {
  api: StockCountApi;
  count: Pick<StockCountReview, 'stockCountId' | 'version'>;
  onCancelled: () => void;
}

/** One command id per cancel attempt; a new id after a refusal (rule 11). */
export function useCancelCount({ api, count, onCancelled }: UseCancelCountOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const cancelIds = useIntentCommandId();
  const [reason, setReason] = useState<StockCountCancelReason | ''>('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function confirm() {
    if (reason === '') {
      return;
    }
    setFailure(null);
    setIsBusy(true);
    const payloadKey = JSON.stringify({
      stockCountId: count.stockCountId,
      expectedVersion: count.version,
      reasonCode: reason,
    });
    try {
      const parsed = cancelStockCountCommandSchema.safeParse({
        commandId: cancelIds.commandIdFor(payloadKey),
        businessDate: branchPlainDate(new Date(), timeZone),
        stockCountId: count.stockCountId,
        expectedVersion: count.version,
        reasonCode: reason,
      });
      if (!parsed.success) {
        throw new Error(t('inventory.stockCount.error.invalid'));
      }
      await api.cancel(parsed.data);
      cancelIds.finish();
      setReason('');
      onCancelled();
      return true;
    } catch (error) {
      setFailure(
        error instanceof Error && error.message === t('inventory.stockCount.error.invalid')
          ? error.message
          : cancelFailureWords(error, t),
      );
      if (error instanceof InventoryCommandFailure) {
        cancelIds.finish();
      }
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return { reason, setReason, failure, isBusy, confirm };
}
