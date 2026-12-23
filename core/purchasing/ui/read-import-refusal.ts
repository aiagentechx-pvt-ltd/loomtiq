import {
  CommandNotJudgedError,
  WriteErrorCode,
  writeFailureSchema,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';

const HTTP_SERVER_ERROR = 500;

/**
 * The refusal in a non-2xx answer to a file import. Throws when the answer does not say whether the
 * file was imported, such as a gateway timeout. Unlike `readCommandRefusal`, any coded answer below
 * 500 but `write_conflict_retry` is a refusal, also a file too large or a conflicting command id,
 * because the upload dialog explains each of them.
 */
export async function readImportRefusal(response: Response): Promise<WriteFailureBody> {
  const { status } = response;
  const refusal = writeFailureSchema.safeParse(await response.json().catch(() => null));
  if (!refusal.success) {
    throw new CommandNotJudgedError(status, `The server answered ${status} without a refusal.`);
  }
  if (refusal.data.code === WriteErrorCode.retryableConflict) {
    throw new CommandNotJudgedError(status, refusal.data.message, 'notJudged');
  }
  if (status >= HTTP_SERVER_ERROR) {
    throw new CommandNotJudgedError(status, refusal.data.message);
  }
  return refusal.data;
}
