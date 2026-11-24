import { sql } from 'drizzle-orm';
import type { AppDatabase } from './client';

export async function selectOne(db: AppDatabase): Promise<boolean> {
  const result = await db.execute<{ ok: number }>(sql`select 1 as ok`);
  return result.rows.length === 1;
}
