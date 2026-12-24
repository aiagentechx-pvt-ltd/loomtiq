import { Logger } from '@nestjs/common';
import { ReceiptPruneWorker } from './receipt-prune-worker';
import { ReceiptPruner } from './receipt-pruner';

const BATCH = 1_000;
const MAX_BATCHES = 10;
const MAX_ROWS = MAX_BATCHES * BATCH;

function prunerWith(
  pruneBatch: (tenantId: string, limit: number) => Promise<number>,
  tenants: () => Promise<readonly string[]> = () => Promise.resolve(['tenant-a']),
  maxRowsPerTenant = MAX_ROWS,
): ReceiptPruner {
  return new ReceiptPruner({ tenants, pruneBatch, maxRowsPerTenant });
}

describe('ReceiptPruner', () => {
  it('WRT-R03 TC2 a tenant is pruned until a batch comes back short', async () => {
    const sizes = [BATCH, BATCH, 500];
    let calls = 0;
    const summary = await prunerWith(() => Promise.resolve(sizes[calls++] ?? 0)).runOnce();
    expect(calls).toBe(3);
    expect(summary).toEqual({ deleted: 2_500, failedTenants: [] });
  });

  it('WRT-R03 TC2 a tenant with endless full batches stops at the limit and the next pass continues', async () => {
    let calls = 0;
    const pruner = prunerWith(() => {
      calls += 1;
      return Promise.resolve(BATCH);
    });
    const first = await pruner.runOnce();
    expect(calls).toBe(MAX_BATCHES);
    expect(first.deleted).toBe(MAX_BATCHES * BATCH);
    await pruner.runOnce();
    expect(calls).toBe(MAX_BATCHES * 2);
  });

  it.each([
    [100, [100]],
    [1_000, [1_000]],
    [2_500, [1_000, 1_000, 500]],
  ])(
    '#530 TC4 a pass deletes at most %i receipts of one tenant',
    async (maxRowsPerTenant, expectedLimits) => {
      const limits: number[] = [];
      const pruner = prunerWith(
        (_tenantId, limit) => {
          limits.push(limit);
          return Promise.resolve(limit);
        },
        undefined,
        maxRowsPerTenant,
      );
      expect((await pruner.runOnce()).deleted).toBe(maxRowsPerTenant);
      expect(limits).toEqual(expectedLimits);
    },
  );

  it('#530 TC8 a tenant that reaches the limit is named in a warning, another is not', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const pruner = prunerWith(
      (tenantId) => Promise.resolve(tenantId === 'tenant-a' ? 100 : 99),
      () => Promise.resolve(['tenant-a', 'tenant-b']),
      100,
    );
    await pruner.runOnce();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tenant-a'));
    warn.mockRestore();
  });

  it('WRT-R03 TC3 a failing tenant is reported by id, the others are pruned, the next pass tries it again', async () => {
    const calls: string[] = [];
    let failB = true;
    const pruner = prunerWith(
      (tenantId) => {
        calls.push(tenantId);
        if (tenantId === 'tenant-b' && failB) {
          return Promise.reject(new Error('boom'));
        }
        return Promise.resolve(7);
      },
      () => Promise.resolve(['tenant-a', 'tenant-b', 'tenant-c']),
    );
    expect(await pruner.runOnce()).toEqual({ deleted: 14, failedTenants: ['tenant-b'] });
    expect(calls).toEqual(['tenant-a', 'tenant-b', 'tenant-c']);
    failB = false;
    expect(await pruner.runOnce()).toEqual({ deleted: 21, failedTenants: [] });
    expect(calls.filter((tenantId) => tenantId === 'tenant-b')).toHaveLength(2);
  });

  it('WRT-R03 TC6 a failed tenant list read ends the pass and the next pass reads again', async () => {
    let reads = 0;
    let pruned = 0;
    const pruner = prunerWith(
      () => {
        pruned += 1;
        return Promise.resolve(0);
      },
      () => {
        reads += 1;
        return reads === 1 ? Promise.reject(new Error('IAM is down')) : Promise.resolve(['a']);
      },
    );
    expect(await pruner.runOnce()).toEqual({ deleted: 0, failedTenants: [] });
    expect(pruned).toBe(0);
    await pruner.runOnce();
    expect(reads).toBe(2);
    expect(pruned).toBe(1);
  });

  it('WRT-R03 TC5 a stopped pruner prunes nothing more', async () => {
    let calls = 0;
    const pruner = prunerWith(() => {
      calls += 1;
      return Promise.resolve(0);
    });
    pruner.stop();
    await pruner.runOnce();
    expect(calls).toBe(0);
  });
});

describe('ReceiptPruneWorker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function pruningWith(runOnce: () => Promise<unknown>, stop: () => void = () => undefined) {
    return { runOnce, stop } as unknown as ReceiptPruner;
  }

  it('WRT-R03 TC5 a pass starts at boot and on each interval, never two at once', async () => {
    vi.useFakeTimers();
    let active = 0;
    let overlap = false;
    let passes = 0;
    const release: Array<() => void> = [];
    const worker = new ReceiptPruneWorker(
      pruningWith(() => {
        passes += 1;
        active += 1;
        overlap ||= active > 1;
        return new Promise((resolve) => {
          release.push(() => {
            active -= 1;
            resolve(undefined);
          });
        });
      }),
      1000,
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3000);
    expect(passes).toBe(1);
    release.shift()?.();
    await vi.advanceTimersByTimeAsync(1000);
    expect(passes).toBe(2);
    expect(overlap).toBe(false);
    release.shift()?.();
    await worker.onModuleDestroy();
  });

  it('WRT-R03 TC5 shutdown stops the pruner, waits for the pass in flight, then closes the pool', async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    let closed = false;
    let stopped = false;
    const worker = new ReceiptPruneWorker(
      pruningWith(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve(undefined);
            };
          }),
        () => {
          stopped = true;
        },
      ),
      1000,
      () => {
        closed = true;
        return Promise.resolve();
      },
    );
    worker.onApplicationBootstrap();
    const destroyed = worker.onModuleDestroy();
    await Promise.resolve();
    expect(stopped).toBe(true);
    expect(closed).toBe(false);
    finish();
    await destroyed;
    expect(closed).toBe(true);
  });

  it('WRT-R03 TC5 an interval of 0 starts no timer', async () => {
    vi.useFakeTimers();
    let passes = 0;
    const worker = new ReceiptPruneWorker(
      pruningWith(() => {
        passes += 1;
        return Promise.resolve();
      }),
      0,
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    expect(passes).toBe(0);
    await worker.onModuleDestroy();
  });
});
