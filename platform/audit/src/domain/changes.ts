import type { AuditAction } from './constants';
import { assertEntityName } from './values';
import type { AuditField } from './values';
import { AuditInputError } from './errors';
import { assertAuditValue, sameAuditValue } from './values';

/**
 * Fields that become rows. An update drops a field whose before and after are
 * equal. A field with neither side is never stored. Insert and delete keep
 * every other supplied field, including an explicit JSON null.
 */
export function fieldsToStore(action: AuditAction, fields: readonly AuditField[]): AuditField[] {
  const seen = new Set<string>();
  const stored: AuditField[] = [];
  for (const field of fields) {
    assertEntityName(field.field, 'field');
    if (seen.has(field.field)) {
      throw new AuditInputError(`Field ${field.field} is listed more than once.`);
    }
    seen.add(field.field);
    assertAuditValue(field.before, `${field.field} before`);
    assertAuditValue(field.after, `${field.field} after`);
    if (field.before === undefined && field.after === undefined) {
      continue;
    }
    if (action === 'update' && sameAuditValue(field.before, field.after)) {
      continue;
    }
    stored.push(field);
  }
  return stored;
}
