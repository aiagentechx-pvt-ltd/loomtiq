import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { ignoreAdminShutdown } from '../src/client';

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

  it('still throws other idle client errors', () => {
    const clients = pool();
    ignoreAdminShutdown(clients as unknown as Pool);
    const error = Object.assign(new Error('connection terminated unexpectedly'), {
      code: '08006',
    });
    expect(() => clients.emit('error', error)).toThrow(error);
  });
});
