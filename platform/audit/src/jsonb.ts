import { sql, type SQL } from 'drizzle-orm';
import type { AuditValue } from './domain/values';

/** SQL NULL when the side is absent. JSON null is stored as jsonb `null`. */
export function toJsonb(value: AuditValue | undefined): SQL | null {
  if (value === undefined) {
    return null;
  }
  return sql`${JSON.stringify(value)}::jsonb`;
}
