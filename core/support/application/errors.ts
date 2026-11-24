import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

export function invalidField(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}
