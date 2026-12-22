import { customType } from 'drizzle-orm/pg-core';

/**
 * A jsonb column that reads back what node-postgres parsed. Drizzle's own `jsonb` parses a string
 * a second time, so the audited decimal string "12.5" would come back as the number 12.5.
 */
export const auditJsonb = customType<{ ['data']: unknown; driverData: unknown }>({
  dataType: () => 'jsonb',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => value,
});
