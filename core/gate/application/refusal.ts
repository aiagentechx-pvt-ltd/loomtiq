import type { gateCommandErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

type GateInRefusal =
  | typeof gateCommandErrors.expectedReceiptNotFound
  | typeof gateCommandErrors.expectedReceiptNotSubmitted
  | typeof gateCommandErrors.expectedReceiptOnSite;

/** The status each refusal travels with. The body carries the gate code, not this one. */
const STATUS_CODE: Record<GateInRefusal['code'], WriteErrorCode> = {
  expected_receipt_not_found: WriteErrorCode.notFound,
  expected_receipt_not_submitted: WriteErrorCode.invalid,
  expected_receipt_on_site: WriteErrorCode.inUse,
};

/**
 * A coded gate refusal. It is a `WriteError`, so every host filter gives it its status,
 * and its body carries the contract code and message instead of the generic ones.
 */
export class GateRefusal extends WriteError {
  constructor(
    private readonly refusal: GateInRefusal,
    field: string,
    value: string,
  ) {
    const code = STATUS_CODE[refusal.code];
    super(code, writeErrorMessage(code), {
      fields: [{ field, message: `${refusal.message} (${value})` }],
    });
    this.name = 'GateRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}
