import type { labellingErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

/**
 * Refusals of the print flow that the contract does not list yet: a job over the sender's size
 * limit, and a layout that names a value its subject does not have (a pack or host set-up fault).
 */
export const printFlowErrors = {
  printJobTooLarge: {
    code: 'print_job_too_large',
    message: 'This print is too large to send as one job. Print fewer labels at a time.',
  },
  labelValueMissing: {
    code: 'label_value_missing',
    message: 'The label layout needs a value this subject does not have. Ask the administrator.',
  },
} as const;

type LabellingRefusalCode =
  | (typeof printFlowErrors)[keyof typeof printFlowErrors]
  | typeof labellingErrors.printerNotFound
  | typeof labellingErrors.printerInactive
  | typeof labellingErrors.printerAddressNotAllowed
  | typeof labellingErrors.printingNotConfigured
  | typeof labellingErrors.printerUnreachable
  | typeof labellingErrors.alreadyPrinted
  | typeof labellingErrors.nothingToReprint
  | typeof labellingErrors.reprintReasonUnknown
  | typeof labellingErrors.subjectNotFound
  | typeof labellingErrors.kindNotForSubject
  | typeof labellingErrors.labelTemplateMissing
  | typeof labellingErrors.labelTemplateSizeMismatch
  | typeof labellingErrors.valueNotEncodable
  | typeof labellingErrors.valueDoesNotFit;

/** The status each refusal travels with. The body carries the labelling code, not this one. */
const STATUS_CODE: Record<LabellingRefusalCode['code'], WriteErrorCode> = {
  printer_not_found: WriteErrorCode.notFound,
  printer_inactive: WriteErrorCode.invalid,
  printer_address_not_allowed: WriteErrorCode.invalid,
  printing_not_configured: WriteErrorCode.invalid,
  printer_unreachable: WriteErrorCode.conflict,
  already_printed: WriteErrorCode.conflict,
  nothing_to_reprint: WriteErrorCode.conflict,
  reprint_reason_unknown: WriteErrorCode.invalid,
  subject_not_found: WriteErrorCode.notFound,
  kind_not_for_subject: WriteErrorCode.invalid,
  label_template_missing: WriteErrorCode.invalid,
  label_template_size_mismatch: WriteErrorCode.invalid,
  value_not_encodable: WriteErrorCode.invalid,
  value_does_not_fit: WriteErrorCode.invalid,
  print_job_too_large: WriteErrorCode.invalid,
  label_value_missing: WriteErrorCode.invalid,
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
