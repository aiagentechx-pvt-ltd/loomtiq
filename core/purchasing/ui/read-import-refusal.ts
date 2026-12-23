import {
  CommandNotJudgedError,
  WriteErrorCode,
  writeFailureSchema,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';

const HTTP_SERVER_ERROR = 500;

/**
 * The refusal in a non-2xx answer to a file import. Throws when the answer does not say whether the
 * file was imported, such as a gateway timeout. A coded answer below 500 is a refusal here, also a
 * file too large or a conflicting command id, because the upload dialog explains each of them.
 */
export async function readImportRefusal(response: Response): Promise<WriteFailureBody> {
  const refusal = writeFailureSchema.safeParse(await response.json().catch(() => null));
  if (
    !refusal.success ||
    response.status >= HTTP_SERVER_ERROR ||
    refusal.data.code === WriteErrorCode.retryableConflict
  ) {
    throw new CommandNotJudgedError(
      response.status,
      `The server answered ${response.status} without a refusal.`,
    );
  }
  return refusal.data;
}
