import type { AdapterTarget } from '../index';
import { testSteps } from '../application/connection-test';
import { testAdapter } from './integration/test-adapter';

const target: AdapterTarget = {
  tenantId: 'tenant_a',
  connectionId: 'connection_a',
  settings: { folder: 'outbound' },
  sandbox: true,
};

describe('the steps of a connection test', () => {
  it('#494 TC6 are the ones the adapter answers for the target', async () => {
    const test = vi.fn(() =>
      Promise.resolve([{ key: 'folder', result: 'ok' as const, message: null }]),
    );

    expect(await testSteps(testAdapter({ test }), target, 1_000)).toEqual([
      { key: 'folder', result: 'ok', message: null },
    ]);
    expect(test).toHaveBeenCalledWith(target, expect.any(AbortSignal));
  });

  it('#494 TC6 are one failed step when the adapter throws', async () => {
    const test = () => Promise.reject(new Error('The folder is not there.'));

    expect(await testSteps(testAdapter({ test }), target, 1_000)).toEqual([
      { key: 'connection_test', result: 'failed', message: 'The folder is not there.' },
    ]);
  });

  it('#494 TC6 are one failed step when the adapter never answers and ignores its signal', async () => {
    const test = () => new Promise<never>(() => undefined);

    expect(await testSteps(testAdapter({ test }), target, 50)).toEqual([
      { key: 'connection_test', result: 'failed', message: 'No answer within 0.05 seconds.' },
    ]);
  });
});
