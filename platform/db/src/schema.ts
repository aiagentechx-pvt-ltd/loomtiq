import { pgSchema, type PgSchema } from 'drizzle-orm/pg-core';
import { assertPostgresIdentifier } from './identifiers';

/** One Postgres schema per module. */
export function moduleSchema<TName extends string>(name: TName): PgSchema<TName> {
  assertPostgresIdentifier(name, 'schema');
  return pgSchema(name);
}
