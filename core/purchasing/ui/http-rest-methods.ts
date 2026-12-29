import {
  closeExpectedReceiptRestResultSchema,
  purchasingCommandPaths,
  purchasingReadPaths,
  restClosureReasonsSchema,
} from '@loomtiq/contracts';
import { readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { postHeldCommand } from './post-held-command';
import type { PurchasingRestApi } from './purchasing-read-api';

/** Closing what is still expected on an expected receipt, and the reasons for it. */
export function httpRestMethods(
  send: (path: string, init?: RequestInit) => Promise<Response>,
): PurchasingRestApi {
  return {
    restClosureReasons: async () => {
      const response = await send(purchasingReadPaths.restClosureReasons);
      if (!response.ok) {
        throw new Error('The reasons for closing a rest could not be loaded.');
      }
      return restClosureReasonsSchema.parse(await readWriteSuccessData(response));
    },
    closeExpectedReceiptRest: (command) =>
      postHeldCommand(
        send,
        withPathId(
          purchasingCommandPaths.closeExpectedReceiptRest,
          '{expectedReceiptId}',
          command.expectedReceiptId,
        ),
        { command, resultSchema: closeExpectedReceiptRestResultSchema },
      ),
  };
}
