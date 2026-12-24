import type { AdapterTarget } from '../index';
import { testLimitMs, testSteps } from '../application/connection-test';
import { testAdapter } from './integration/test-adapter';

const target: AdapterTarget = {
  tenantId: 'tenant_a',
  connectionId: 'connection_a',
  settings: { folder: 'outbound' },
  sandbox: true,
};

describe('the steps of a connection test', () => {
  it('#494 TC6 are one failed step when the adapter never answers and ignores its signal', async () => {
    const test = () => new Promise<never>(() => undefined);

    expect(await testSteps(testAdapter({ test }), target, 50)).toEqual([
      { key: 'connection_test', result: 'failed', message: 'No answer within 0.05 seconds.' },
    ]);
  });

  it('#494 TC6 name the limit also when the adapter heeds its signal', async () => {
    const test = (_target: AdapterTarget, signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('This operation was aborted'));
        });
      });

    expect(await testSteps(testAdapter({ test }), target, 50)).toEqual([
      { key: 'connection_test', result: 'failed', message: 'No answer within 0.05 seconds.' },
    ]);
  });

  it('#494 TC6 are one failed step when the adapter answers none', async () => {
    const test = () => Promise.resolve([]);

    expect(await testSteps(testAdapter({ test }), target, 1_000)).toEqual([
      {
        key: 'connection_test',
        result: 'failed',
        message: 'Adapter adapter_a gave no valid steps.',
      },
    ]);
  });

  it.each([
    { adapterTimeoutSeconds: 10, limitMs: 10_000 },
    { adapterTimeoutSeconds: 60, limitMs: 25_000 },
  ])(
    '#494 TC6 are waited for $limitMs ms when the connection allows $adapterTimeoutSeconds seconds',
    ({ adapterTimeoutSeconds, limitMs }) => {
      expect(testLimitMs(adapterTimeoutSeconds)).toBe(limitMs);
    },
  );
});
