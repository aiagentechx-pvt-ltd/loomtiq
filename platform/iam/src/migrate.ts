import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { IamDatabase } from './db.js';

export function migrationsFolder(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '../migrations');
}

export async function migrateIam(db: IamDatabase): Promise<void> {
  await migrate(db, {
    migrationsFolder: migrationsFolder(),
    migrationsSchema: 'iam',
  });
}
