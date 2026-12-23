import { WriteError, WriteErrorCode, writeErrorMessage } from './envelope';
import { hasSqlState } from './unique';

const SERIALIZATION_FAILURE = '40001';
const DEADLOCK_DETECTED = '40P01';

/**
 * PostgreSQL aborted this transaction so that a concurrent one could finish. Nothing was written,
 * so the caller may send the same write again. Any other error is returned as it is.
 */
export function asRetryableConflict(error: unknown): unknown {
  if (!hasSqlState(error, DEADLOCK_DETECTED) && !hasSqlState(error, SERIALIZATION_FAILURE)) {
    return error;
  }
  return new WriteError(
    WriteErrorCode.retryableConflict,
    writeErrorMessage(WriteErrorCode.retryableConflict),
    { cause: error },
  );
}
