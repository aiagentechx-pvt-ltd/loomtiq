import type { labellingErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

type LabellingRefusalCode =
  | typeof labellingErrors.printerNotFound
  | typeof labellingErrors.printerAddressNotAllowed
  | typeof labellingErrors.printingNotConfigured;

/** The status each refusal travels with. The body carries the labelling code, not this one. */
const STATUS_CODE: Record<LabellingRefusalCode['code'], WriteErrorCode> = {
  printer_not_found: WriteErrorCode.notFound,
  printer_address_not_allowed: WriteErrorCode.invalid,
  printing_not_configured: WriteErrorCode.invalid,
};

/**
 * A coded labelling refusal. It is a `WriteError`, so every host filter gives it its status,
 * and its body carries the contract code and message instead of the generic ones.
 */
export class LabellingRefusal extends WriteError {
  constructor(
    private readonly refusal: LabellingRefusalCode,
    field: string,
    value: string,
  ) {
    const code = STATUS_CODE[refusal.code];
    super(code, writeErrorMessage(code), {
      fields: [{ field, message: `${refusal.message} (${value})` }],
    });
    this.name = 'LabellingRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}
