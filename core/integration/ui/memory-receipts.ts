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
      return Promise.resolve({
        ok: false,
        failure: {
          code: 'idempotency_conflict',
          message: 'This command id was used with another payload.',
        },
      });
    }
    return Promise.resolve({ ok: true, result: receipt.result });
  }
}
