import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { createPool, ignoreAdminShutdown } from '../src/client';

function pool(): EventEmitter {
  return new EventEmitter();
}

describe('ignoreAdminShutdown', () => {
  it('ignores an idle client terminated by an administrator', () => {
    const clients = pool();
    ignoreAdminShutdown(clients as unknown as Pool);
    const error = Object.assign(new Error('terminating connection due to administrator command'), {
      code: '57P01',
    });
    expect(() => clients.emit('error', error)).not.toThrow();
  });

  it('ignores administrator shutdown when a wrapper stores it on cause', () => {
    const clients = pool();
    ignoreAdminShutdown(clients as unknown as Pool);
    const cause = Object.assign(new Error('terminating connection due to administrator command'), {
      code: '57P01',
    });
    expect(() => clients.emit('error', new Error('pool lost a client', { cause }))).not.toThrow();
  });

  it('#156 TC1 logs another idle client error with its code and does not throw', () => {
    const logged = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const clients = pool();
    ignoreAdminShutdown(clients as unknown as Pool);
    const error = Object.assign(new Error('connection terminated unexpectedly'), {
      code: '08006',
    });
    expect(() => clients.emit('error', error)).not.toThrow();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('code=08006'));
    logged.mockRestore();
  });

  it('#156 TC2 does not log an administrator shutdown', () => {
    const logged = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const clients = pool();
    ignoreAdminShutdown(clients as unknown as Pool);
    clients.emit('error', Object.assign(new Error('terminated'), { code: '57P01' }));
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it('#156 TC3 gives pools a connection timeout and an idle timeout', async () => {
    const pools = createPool('postgres://localhost:1/none');
    expect(pools.options.connectionTimeoutMillis).toBeGreaterThan(0);
    expect(pools.options.idleTimeoutMillis).toBeGreaterThan(0);
    await pools.end();
  });
});
