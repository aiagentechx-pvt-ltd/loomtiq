import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';

/** The `CREATE INDEX` text Postgres keeps for one index of the inventory schema, or null. */
export async function readIndexDefinition(
  connectionString: string,
  indexName: string,
): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const result = await pool.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where schemaname = 'inventory' and indexname = $1",
      [indexName],
    );
    return result.rows[0]?.indexdef ?? null;
  } finally {
    await pool.end();
  }
}
