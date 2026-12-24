import type { integrationSetupErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

type IntegrationError = (typeof integrationSetupErrors)[keyof typeof integrationSetupErrors];

/** One field a refusal names, with the value or the reason behind it. */
export interface RefusedField {
  readonly field: string;
  readonly detail: string;
}

/**
 * A coded refusal of this module. It is a `WriteError`, so the write path treats it as one, and its
 * body carries the contract's code and message instead of the generic ones.
 */
export class IntegrationRefusal extends WriteError {
  constructor(
    private readonly refusal: IntegrationError,
    fields: readonly RefusedField[],
  ) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fields.map(({ field, detail }) => ({
        field,
        message: `${refusal.message} (${detail})`,
      })),
    });
    this.name = 'IntegrationRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}
