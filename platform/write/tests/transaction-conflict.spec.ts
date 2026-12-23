import { WriteError, WriteErrorCode } from '../src';
import { asRetryableConflict } from '../src/transaction-conflict';

describe('#420 a transaction that PostgreSQL aborted to resolve a conflict', () => {
  it.each([
    ['a deadlock', '40P01'],
    ['a serialization failure', '40001'],
  ])('#420 TC3 %s becomes a retryable 409 that keeps its cause', (_name, code) => {
    const driverError = new Error('query failed', { cause: { code } });

    const failure = asRetryableConflict(driverError);

    expect(failure).toBeInstanceOf(WriteError);
    expect(failure).toMatchObject({
      code: WriteErrorCode.retryableConflict,
      status: 409,
      cause: driverError,
    });
  });

  it('#420 TC4 any other error is returned unchanged', () => {
    const uniqueViolation = new Error('query failed', { cause: { code: '23505' } });
    const refusal = new WriteError(WriteErrorCode.notFound, 'The record was not found.');

    expect(asRetryableConflict(uniqueViolation)).toBe(uniqueViolation);
    expect(asRetryableConflict(refusal)).toBe(refusal);
  });
});
