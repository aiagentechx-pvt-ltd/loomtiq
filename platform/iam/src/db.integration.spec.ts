import { createDatabase } from './db.js';
import { organization } from './schema.js';
import { openIntegrationDatabase } from './integration-database.js';

describe('IAM database pool (integration)', () => {
  let url: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const opened = await openIntegrationDatabase();
    close = opened.close;
    const { connectionString } = opened.db.$client.options;
    if (connectionString === undefined) {
      throw new Error('the integration database has no connection string');
    }
    url = connectionString;
  }, 180_000);

  afterAll(async () => {
    await close();
  });

  it('PERF-F10 TC4 a busy pool fails fast instead of waiting', async () => {
    const { pool, db } = createDatabase(url, {
      max: 1,
      connectionTimeoutMs: 300,
      idleTimeoutMs: 10_000,
    });
    try {
      const held = await pool.connect();
      try {
        const startedAt = Date.now();
        const failure = await db
          .select()
          .from(organization)
          .limit(1)
          .then(
            () => undefined,
            (error: unknown) => error,
          );
        expect(Date.now() - startedAt).toBeLessThan(2000);
        // Drizzle may wrap the pool's error, so read the cause as well.
        const reason =
          failure instanceof Error
            ? `${failure.message} ${String(failure.cause)}`
            : String(failure);
        expect(reason).toMatch(/timeout exceeded when trying to connect/);
      } finally {
        held.release();
      }
    } finally {
      await pool.end();
    }
  });
});
