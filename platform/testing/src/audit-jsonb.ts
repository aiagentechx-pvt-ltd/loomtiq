import { customType } from 'drizzle-orm/pg-core';

/** Reads jsonb as node-postgres parsed it; see `auditJsonb` in `platform/audit/infra/audit-jsonb.ts`; keep the two the same. */
export const probeJsonb = customType<{ ['data']: unknown; driverData: unknown }>({
  dataType: () => 'jsonb',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => value,
});
