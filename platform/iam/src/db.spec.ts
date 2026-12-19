import { vi } from 'vitest';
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

  it('#675 TC1 logs an idle client error with the pool name and keeps the process running', async () => {
    const written: string[] = [];
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    const { pool } = createDatabase(url);
    try {
      expect(() => pool.emit('error', new Error('connection terminated'))).not.toThrow();
    } finally {
      stderr.mockRestore();
      await pool.end();
    }
    expect(written.join('')).toContain(
      '[iam] idle pool client error message=connection terminated',
    );
  });

  it('#675 TC2 never writes the connection string to the log', async () => {
    const written: string[] = [];
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    const { pool } = createDatabase(url);
    try {
      pool.emit('error', new Error('connection terminated'));
    } finally {
      stderr.mockRestore();
      await pool.end();
    }
    expect(written.join('')).not.toContain('iam:iam@');
  });
});
