import { useState } from 'react';
import {
  postStockCountCommandSchema,
  type PostStockCountCommand,
  type StockCountReview,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { StockCountApi } from './stock-count-api';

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
  const { held, send, notJudgedWords } = useHeldCommand<PostStockCountCommand>();
  const [failure, setFailure] = useState<string | null>(null);
  const [isPosting, setIsPosting] = useState(false);

  function newCommand(): PostStockCountCommand | undefined {
    const intent = { stockCountId: review.stockCountId, expectedVersion: review.version };
    return postStockCountCommandSchema.safeParse({
      commandId: postIds.commandIdFor(JSON.stringify(intent)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...intent,
    }).data;
  }

  async function post() {
    if (!canPost) {
      return;
    }
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('inventory.stockCount.error.invalid'));
      return;
    }
    setFailure(null);
    setIsPosting(true);
    try {
      await send(command, (sent) => api.post(sent));
      postIds.finish();
      onPosted();
    } catch (error) {
      if (error instanceof InventoryCommandFailure) {
        setFailure(error.message);
        postIds.finish();
      } else {
        setFailure(notJudgedWords(error));
      }
    } finally {
      setIsPosting(false);
    }
  }

  return { failure, isPosting, post };
}
