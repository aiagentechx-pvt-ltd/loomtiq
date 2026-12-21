import { useState } from 'react';
import {
  cancelStockCountCommandSchema,
  type CancelStockCountCommand,
  type StockCountReview,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';
import type { StockCountCancelReason } from './stock-count-cancel-reasons';

export interface UseCancelCountOptions {
  api: StockCountApi;
  count: Pick<StockCountReview, 'stockCountId' | 'version'>;
  onCancelled: () => void;
}

/** One command id per cancel attempt, kept until the server judges it; a new id after a refusal (rule 11). */
export function useCancelCount({ api, count, onCancelled }: UseCancelCountOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const cancelIds = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<CancelStockCountCommand>();
  const [reason, setReason] = useState<StockCountCancelReason | ''>('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  function newCommand(): CancelStockCountCommand | undefined {
    const intent = {
      stockCountId: count.stockCountId,
      expectedVersion: count.version,
      reasonCode: reason,
    };
    return cancelStockCountCommandSchema.safeParse({
      commandId: cancelIds.commandIdFor(JSON.stringify(intent)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...intent,
    }).data;
  }

  async function confirm() {
    if (reason === '') {
      return;
    }
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('inventory.stockCount.error.invalid'));
      return false;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await send(command, (sent) => api.cancel(sent));
      cancelIds.finish();
      setReason('');
      onCancelled();
      return true;
    } catch (error) {
      if (error instanceof InventoryCommandFailure) {
        setFailure(error.message);
        cancelIds.finish();
      } else {
        setFailure(notJudgedWords(error));
      }
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return { reason, setReason, failure, isBusy, isLocked: isBusy || held !== null, confirm };
}
