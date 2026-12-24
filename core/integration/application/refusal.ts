import type { integrationSetupErrors } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

type IntegrationError = (typeof integrationSetupErrors)[keyof typeof integrationSetupErrors];

/** One field a refusal names, with the value or the reason behind it. */
export interface RefusedField {
  readonly field: string;
  readonly detail: string;
}

/**
 * A coded refusal of this module. It is a `WriteError`, so the write path treats it as one, and the
 * module's filter answers with the contract's code and message.
 */
export class IntegrationRefusal extends WriteError {
  readonly refusalCode: IntegrationError['code'];
  readonly contractMessage: string;

  constructor(error: IntegrationError, fields: readonly RefusedField[]) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fields.map(({ field, detail }) => ({
        field,
        message: `${error.message} (${detail})`,
      })),
    });
    this.name = 'IntegrationRefusal';
    this.refusalCode = error.code;
    this.contractMessage = error.message;
  }
}
