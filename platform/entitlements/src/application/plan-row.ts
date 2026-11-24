import { appendAudit, type AuditField, type OpenAuditSession } from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import { insertEntitlementIfMissing, type EntitlementRow } from '../../infra/repository';
import { DEFAULT_PLAN, DEFAULT_PLAN_CODE, type Plan, type PlanState } from '../domain/plan';

/** The audited columns of an entitlement row, with the names the audit log shows. */
export const PLAN_FIELDS = {
  planCode: 'plan_code',
  isDefault: 'is_default',
  features: 'features',
  limits: 'limits',
  validFrom: 'valid_from',
  validTo: 'valid_to',
  state: 'state',
} as const satisfies Partial<Record<keyof EntitlementRow, string>>;

/** Audit fields for a row: every plan column, `before` only when there was a row before. */
export function planAuditFields(
  record: EntitlementRow,
  before: EntitlementRow | null,
): AuditField[] {
  const fields: AuditField[] = before ? [] : [{ field: 'product', after: record.product }];
  for (const [name, field] of Object.entries(PLAN_FIELDS) as [keyof typeof PLAN_FIELDS, string][]) {
    fields.push({ field, ...(before ? { before: before[name] } : {}), after: record[name] });
  }
  return fields;
}

/** The rules' view of a row. No row, or the default row, is the default plan. */
export function planFromRow(row: EntitlementRow | undefined): Plan {
  if (!row || row.isDefault) {
    return DEFAULT_PLAN;
  }
  return {
    planCode: row.planCode,
    allFeatures: false,
    features: row.features,
    limits: row.limits,
    validFrom: row.validFrom,
    validTo: row.validTo,
    state: row.state as PlanState,
  };
}

/**
 * Makes sure the tenant has a row for the product, so a reservation and a plan change always
 * lock the same row. A missing row becomes the default plan (every feature, no limits) and the
 * insert is audited in the caller's transaction. Runs only inside an audited write session.
 */
export async function ensurePlanRow(
  tx: AppDatabase,
  session: OpenAuditSession,
  product: string,
): Promise<void> {
  const created = await insertEntitlementIfMissing(tx, {
    tenantId: session.tenantId,
    product,
    planCode: DEFAULT_PLAN_CODE,
    isDefault: true,
    features: [],
    limits: {},
    validFrom: null,
    validTo: null,
    state: 'active',
    createdBy: session.actorId,
    updatedBy: session.actorId,
  });
  if (created) {
    await appendAudit(tx, {
      module: 'entitlement',
      entity: 'entitlement',
      entityId: created.id,
      action: 'insert',
      branchId: null,
      fields: planAuditFields(created, null),
    });
  }
}
