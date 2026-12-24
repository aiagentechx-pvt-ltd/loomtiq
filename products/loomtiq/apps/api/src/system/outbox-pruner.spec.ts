import { Logger } from '@nestjs/common';
import { OutboxPruner, type OutboxPrunerDeps } from './outbox-pruner';

const nothingOld = { deleted: 0, kept: 0, stoppedAtLimit: false };

const prunerOver = (tenants: readonly string[], pruneTenant: OutboxPrunerDeps['pruneTenant']) =>
  new OutboxPruner({ tenants: () => Promise.resolve(tenants), pruneTenant });

const logged = (level: 'log' | 'warn' | 'error') =>
  vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);

describe('a pass of the outbox cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('#1337 TC8 goes on after a tenant that fails, and names it in the log', async () => {
    const error = logged('error');
    const pruned: string[] = [];
    const pruner = prunerOver(['tenant-a', 'tenant-b'], (tenantId) => {
      pruned.push(tenantId);
      return tenantId === 'tenant-a'
        ? Promise.reject(new Error('the check could not be read'))
        : Promise.resolve(nothingOld);
    });

    await pruner.runOnce();

    expect(pruned).toEqual(['tenant-a', 'tenant-b']);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'Outbox pruning failed for tenant tenant-a. the check could not be read',
    );
  });

  it('#1337 TC6 warns of a tenant that has more old events than one pass deletes', async () => {
    logged('log');
    const warn = logged('warn');
    const pruner = prunerOver(['tenant-a', 'tenant-b'], (tenantId) =>
      Promise.resolve({ deleted: 100, kept: 0, stoppedAtLimit: tenantId === 'tenant-a' }),
    );

    await pruner.runOnce();

    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('tenant-a'));
  });

  it('#1337 TC3 says how many old events a connection still holds, and nothing of a tenant without any', async () => {
    const log = logged('log');
    const pruner = prunerOver(['tenant-a', 'tenant-b'], (tenantId) =>
      Promise.resolve(tenantId === 'tenant-a' ? { ...nothingOld, kept: 7 } : nothingOld),
    );

    await pruner.runOnce();

    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Deleted 0 old outbox events of tenant tenant-a, kept 7 that a connection still needs.',
    );
  });

  it('#1337 TC8 takes no further tenant after it is stopped', async () => {
    const pruned: string[] = [];
    const pruner = prunerOver(['tenant-a', 'tenant-b'], (tenantId, stop) => {
      pruned.push(tenantId);
      pruner.stop();
      expect(stop.aborted).toBe(true);
      return Promise.resolve(nothingOld);
    });

    await pruner.runOnce();
    await pruner.runOnce();

    expect(pruned).toEqual(['tenant-a']);
  });
});
