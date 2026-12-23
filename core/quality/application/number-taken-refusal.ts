import { documentNumberErrors } from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

const { numberTaken } = documentNumberErrors;
const REFUSAL_HTTP_STATUS = 422;

/**
 * Another document already has the number the series gave. It carries its own status: a goods
 * receipt confirm creates inspection requests too, and its number refusals answer 422.
 */
export class NumberTakenRefusal extends WriteError {
  override readonly status = REFUSAL_HTTP_STATUS;

  /** `takenNumber` is the document type and the number, such as "inspection_request INSP-00001". */
  constructor(takenNumber: string) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'number', message: `${numberTaken.message} (${takenNumber})` }],
    });
    this.name = 'NumberTakenRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: numberTaken.code, message: numberTaken.message };
  }
}
