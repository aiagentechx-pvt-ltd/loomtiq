import { createProbePool, pingDatabase, pingPool } from '../src/client';

const UNREACHABLE_URL = 'postgresql://loomtiq:loomtiq@127.0.0.1:1/loomtiq';

describe('pingDatabase', () => {
  it('returns false when the database cannot be reached', async () => {
    await expect(pingDatabase(UNREACHABLE_URL)).resolves.toBe(false);
  }, 10_000);
});

describe('pingPool', () => {
  it('PERF-F07 TC3 answers false within ten seconds when the address is unreachable', async () => {
    const pool = createProbePool(UNREACHABLE_URL);
    try {
      await expect(pingPool(pool)).resolves.toBe(false);
    } finally {
      await pool.end();
    }
  }, 10_000);
});
