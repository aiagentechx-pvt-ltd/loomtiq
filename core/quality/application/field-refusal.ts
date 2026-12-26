import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** The refusal of one field, with the contract's words for it. */
export function refusalOf(field: string, message: string): WriteError {
  const fields = [{ field, message }];
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}
