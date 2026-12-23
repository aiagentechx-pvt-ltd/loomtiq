import type { qualityDecisionErrors, qualityStockKeyErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

export type DecisionError =
  | (typeof qualityDecisionErrors)[keyof typeof qualityDecisionErrors]
  | typeof qualityStockKeyErrors.underInspection;

/**
 * A refusal that carries its contract code: of a decision, or of creating a request on stock that
 * another open request holds. It is a `WriteError`, so every host filter gives it its status, and
 * its body carries the contract code instead of the generic one.
 */
export class DecisionRefusal extends WriteError {
  constructor(
    private readonly error: DecisionError,
    field: string,
    values: readonly string[] = [],
  ) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: [error.message, ...values].join(' ') }],
    });
    this.name = 'DecisionRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.error.code, message: this.error.message };
  }
}
