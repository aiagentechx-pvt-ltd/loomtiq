import { useState } from 'react';
import { postStockCountCommandSchema, type StockCountReview } from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';

type Messages = ReturnType<typeof useMessages>;

function postFailureWords(error: unknown, t: Messages): string {
  if (!(error instanceof InventoryCommandFailure)) {
    return t('inventory.stockCount.error.send');
  }
  return error.message;
}

export interface UseCountPostOptions {
  api: StockCountApi;
  review: StockCountReview;
  canPost: boolean;
  onPosted: () => void;
}

/** Sends post with the version the reviewer read; reuses the command id on retry (rule 11). */
export function useCountPost({ api, review, canPost, onPosted }: UseCountPostOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const postIds = useIntentCommandId();
  const [failure, setFailure] = useState<string | null>(null);
  const [isPosting, setIsPosting] = useState(false);

  async function post() {
    if (!canPost) {
      return;
    }
    setFailure(null);
    setIsPosting(true);
    const payloadKey = JSON.stringify({
      stockCountId: review.stockCountId,
      expectedVersion: review.version,
    });
    try {
      const parsed = postStockCountCommandSchema.safeParse({
        commandId: postIds.commandIdFor(payloadKey),
        businessDate: branchPlainDate(new Date(), timeZone),
        stockCountId: review.stockCountId,
        expectedVersion: review.version,
      });
      if (!parsed.success) {
        throw new Error(t('inventory.stockCount.error.invalid'));
      }
      await api.post(parsed.data);
      postIds.finish();
      onPosted();
    } catch (error) {
      setFailure(
        error instanceof Error && error.message === t('inventory.stockCount.error.invalid')
          ? error.message
          : postFailureWords(error, t),
      );
      if (error instanceof InventoryCommandFailure) {
        postIds.finish();
      }
    } finally {
      setIsPosting(false);
    }
  }

  return { failure, isPosting, post };
}
