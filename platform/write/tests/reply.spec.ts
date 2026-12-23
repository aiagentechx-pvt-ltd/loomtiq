import { WriteError, WriteErrorCode, replyWithWriteError } from '../src';

describe('the answer to a refused write', () => {
  it('#1056 carries the status and the stable body of the refusal', () => {
    const refusal = new WriteError(WriteErrorCode.inUse, 'Riverside plant is in use.');
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));

    replyWithWriteError(refusal, { status });

    expect(status).toHaveBeenCalledWith(refusal.status);
    expect(json).toHaveBeenCalledWith({
      code: WriteErrorCode.inUse,
      message: 'Riverside plant is in use.',
    });
  });
});
