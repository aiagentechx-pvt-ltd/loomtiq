import { appendAudit, readOpenAuditSession } from '@loomtiq/audit';
import { readSessionSetting, type AppDatabase } from '@loomtiq/db';
import {
  closeAllocation,
  countOpen,
  countOpenByKind,
  findEntitlement,
  findOpenAllocation,
  insertAllocation,
} from '../../infra/repository';
import { limitReached, planNotActive } from '../domain/errors';
import {
  assertToday,
  inactiveReason,
  limitFor,
  planHasFeature,
  type PlanState,
} from '../domain/plan';
import { ensurePlanRow, planFromRow } from './plan-row';

export interface UnitRef {
  readonly product: string;
  /** A resource kind such as `named-user` or `site`. */
  readonly kind: string;
  /** The thing that takes the unit, such as a user id or a branch id. */
  readonly subject: string;
}

export interface ReserveInput extends UnitRef {
  /** Today's business date, `YYYY-MM-DD`, that the plan's end date is compared with. */
  readonly today: string;
}

export interface ReserveResult {
  /** False when the subject already held an open unit. */
  readonly allocated: boolean;
}

export interface Usage {
  readonly product: string;
  readonly planCode: string;
  /** True while no plan has been applied: every feature, no limits. */
  readonly isDefault: boolean;
  readonly allFeatures: boolean;
  readonly features: readonly string[];
  readonly limits: Readonly<Record<string, number>>;
  readonly inUse: Readonly<Record<string, number>>;
  /** Null for the default plan, which has no start date. */
  readonly validFrom: string | null;
  readonly validTo: string | null;
  /** The state in force on `today`: an active plan past its end date is `expired`. */
  readonly state: PlanState;
  /** True when new units are refused (E1). */
  readonly blocked: boolean;
}

async function sessionTenant(tx: AppDatabase): Promise<string> {
  const tenantId = await readSessionSetting(tx, 'app.tenant_id');
  if (!tenantId) {
    throw new Error('Entitlements run inside a tenant transaction.');
  }
  return tenantId;
}

/** Whether the plan includes a feature. Keeps working when the plan is suspended or expired. */
export async function hasFeature(tx: AppDatabase, product: string, key: string): Promise<boolean> {
  const tenantId = await sessionTenant(tx);
  return planHasFeature(planFromRow(await findEntitlement(tx, tenantId, product)), key);
}

/**
 * Takes one unit for a subject inside the caller's audited write, so it commits or rolls back
 * with the caller's change. The tenant's plan row is created if missing and then locked, so two
 * callers cannot share the last unit and a plan change waits for them. Reserving a subject that
 * already holds a unit does nothing.
 */
export async function reserve(tx: AppDatabase, input: ReserveInput): Promise<ReserveResult> {
  assertToday(input.today);
  const session = await readOpenAuditSession(tx);
  await ensurePlanRow(tx, session, input.product);
  const row = await findEntitlement(tx, session.tenantId, input.product, true);
  if (await findOpenAllocation(tx, session.tenantId, input.product, input.kind, input.subject)) {
    return { allocated: false };
  }
  const plan = planFromRow(row);
  const reason = inactiveReason(plan, input.today);
  if (reason) {
    throw planNotActive(input.kind, reason);
  }
  const limit = limitFor(plan, input.kind);
  if (limit !== null) {
    const inUse = await countOpen(tx, session.tenantId, input.product, input.kind);
    if (inUse >= limit) {
      throw limitReached(input.kind, limit, inUse);
    }
  }
  const created = await insertAllocation(tx, {
    tenantId: session.tenantId,
    product: input.product,
    kind: input.kind,
    subject: input.subject,
    createdBy: session.actorId,
    updatedBy: session.actorId,
  });
  if (!created) {
    return { allocated: false };
  }
  await appendAudit(tx, {
    module: 'entitlement',
    entity: 'allocation',
    entityId: created.id,
    action: 'insert',
    branchId: null,
    fields: [
      { field: 'product', after: created.product },
      { field: 'kind', after: created.kind },
      { field: 'subject', after: created.subject },
      { field: 'allocated_at', after: created.allocatedAt.toISOString() },
    ],
  });
  return { allocated: true };
}

/** Gives a unit back inside the caller's audited write. Releasing a subject that holds none does nothing. */
export async function release(tx: AppDatabase, input: UnitRef): Promise<{ released: boolean }> {
  const session = await readOpenAuditSession(tx);
  const closed = await closeAllocation(
    tx,
    session.tenantId,
    input.product,
    input.kind,
    input.subject,
    session.actorId,
  );
  if (!closed?.releasedAt) {
    return { released: false };
  }
  await appendAudit(tx, {
    module: 'entitlement',
    entity: 'allocation',
    entityId: closed.id,
    action: 'update',
    branchId: null,
    fields: [{ field: 'released_at', before: null, after: closed.releasedAt.toISOString() }],
  });
  return { released: true };
}

/** The plan, what is in use, and whether new units are refused on `today` (`YYYY-MM-DD`). */
export async function usage(tx: AppDatabase, product: string, today: string): Promise<Usage> {
  assertToday(today);
  const tenantId = await sessionTenant(tx);
  const row = await findEntitlement(tx, tenantId, product);
  const plan = planFromRow(row);
  const reason = inactiveReason(plan, today);
  return {
    product,
    planCode: plan.planCode,
    isDefault: !row || row.isDefault,
    allFeatures: plan.allFeatures,
    features: plan.features,
    limits: plan.limits,
    inUse: await countOpenByKind(tx, tenantId, product),
    validFrom: plan.validFrom,
    validTo: plan.validTo,
    state: reason ?? plan.state,
    blocked: reason !== null,
  };
}
