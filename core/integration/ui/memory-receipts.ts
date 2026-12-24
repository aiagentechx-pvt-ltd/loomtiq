import { WriteErrorCode, writeErrorMessage, writeRefusal } from '@loomtiq/write/envelope';
import type { IntegrationWriteResult } from './integration-api';

interface Receipt<Result> {
  payloadKey: string;
  result: Result;
}

/**
 * What the server answers for a command id sent again: the stored result, or a conflict when the
 * body differs. A refused command leaves no receipt.
 */
export class MemoryReceipts<Result> {
  private readonly receipts = new Map<string, Receipt<Result>>();

  answer(
    command: { commandId: string },
    run: () => IntegrationWriteResult<Result>,
  ): Promise<IntegrationWriteResult<Result>> {
    const payloadKey = JSON.stringify(command);
    const receipt = this.receipts.get(command.commandId);
    if (receipt === undefined) {
      const outcome = run();
      if (outcome.ok) {
        this.receipts.set(command.commandId, { payloadKey, result: outcome.result });
      }
      return Promise.resolve(outcome);
    }
    if (receipt.payloadKey !== payloadKey) {
      return Promise.resolve(
        writeRefusal({
          code: WriteErrorCode.idempotencyConflict,
          message: writeErrorMessage(WriteErrorCode.idempotencyConflict),
        }),
      );
    }
    return Promise.resolve({ ok: true, result: receipt.result });
  }
}
