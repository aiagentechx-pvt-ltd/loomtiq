import { createDatabase, DEFAULT_POOL_SETTINGS } from './db.js';

const url = 'postgresql://iam:iam@localhost:5432/iam';

describe('createDatabase', () => {
  it('PERF-F10 TC1 gives the pool the default size and timeouts when no settings are passed', async () => {
    const { pool } = createDatabase(url);
    expect(pool.options.max).toBe(DEFAULT_POOL_SETTINGS.max);
    expect(pool.options.connectionTimeoutMillis).toBe(DEFAULT_POOL_SETTINGS.connectionTimeoutMs);
    expect(pool.options.idleTimeoutMillis).toBe(DEFAULT_POOL_SETTINGS.idleTimeoutMs);
    await pool.end();
  });

  it('PERF-F10 TC2 gives the pool the size and timeouts it is passed', async () => {
    const { pool } = createDatabase(url, {
      max: 25,
      connectionTimeoutMs: 3000,
      idleTimeoutMs: 5000,
    });
    expect(pool.options.max).toBe(25);
    expect(pool.options.connectionTimeoutMillis).toBe(3000);
    expect(pool.options.idleTimeoutMillis).toBe(5000);
    await pool.end();
  });
});
