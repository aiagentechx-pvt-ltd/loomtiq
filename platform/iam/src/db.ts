import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { iamTables } from './schema.js';

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema: iamTables });
  return { pool, db };
}

export type IamDatabase = ReturnType<typeof createDatabase>['db'];
