import { createHash } from 'node:crypto';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import {
  applyPolicyPatch,
  checkPolicyPatch,
  isPolicyApplication,
  isPolicyField,
  isReadAt,
  layerPolicy,
  policyValuesOf,
  type PolicyApplication,
  type PolicyOverrides,
  type PolicyValue,
  type PolicyValues,
  type ResolvedPolicy,
} from './policy-values.js';
import { organization, policy } from './schema.js';

export class PolicyError extends Error {
  constructor(
    readonly code:
      'organisation-missing' | 'application-unknown' | 'value-invalid' | 'value-not-read',
    message: string,
    /** The dotted names of the values a refusal is about. */
    readonly fields: readonly string[] = [],
  ) {
    super(message);
    this.name = 'PolicyError';
  }
}

/** The overrides one level holds. A level never saved is version 0 with no overrides. */
export interface PolicyLevel {
  /** The same id before and after the level's first save. */
  id: string;
  application: PolicyApplication | null;
  version: number;
  overrides: PolicyOverrides;
  updatedAt: Date;
  updatedBy: string;
}

/** A level and what applies at it once the levels above are folded in. */
export interface EffectivePolicy {
  level: PolicyLevel;
  resolved: ResolvedPolicy;
  values: PolicyValues;
}

/** A name-based UUID (version 5 layout) for a level, so it needs no row to have an id. */
export function policyLevelId(
  organizationId: string,
  application: PolicyApplication | null,
): string {
  const hash = createHash('sha1')
    .update(`iam.policy:${organizationId}:${application ?? ''}`)
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

function levelWhere(organizationId: string, application: PolicyApplication | null) {
  return and(
    eq(policy.organizationId, organizationId),
    application === null ? isNull(policy.application) : eq(policy.application, application),
  );
}

function assertApplication(
  application: string | null,
): asserts application is PolicyApplication | null {
  if (application !== null && !isPolicyApplication(application)) {
    throw new PolicyError('application-unknown', 'This application is not known.');
  }
}

type PolicyRow = typeof policy.$inferSelect;

function toLevel(
  organizationId: string,
  application: PolicyApplication | null,
  row: PolicyRow | undefined,
): PolicyLevel {
  if (!row) {
    return {
      id: policyLevelId(organizationId, application),
      application,
      version: 0,
      overrides: {},
      updatedAt: new Date(0),
      updatedBy: '',
    };
  }
  const overrides: Record<string, number | boolean> = {};
  for (const [field, value] of Object.entries(row.overrides)) {
    if (isPolicyField(field)) {
      overrides[field] = value;
    }
  }
  return {
    id: row.id,
    application,
    version: row.version,
    overrides,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

/** The overrides one organisation holds at one level. Another organisation's rows are never read. */
export async function readPolicyLevel(
  db: IamDatabase,
  organizationId: string,
  application: string | null,
): Promise<PolicyLevel> {
  assertApplication(application);
  const [row] = await db.select().from(policy).where(levelWhere(organizationId, application));
  return toLevel(organizationId, application, row);
}

/**
 * The effective policy of a customer, or of one of its applications, with the source of each
 * value: the application level, then the customer level, then the global default. This is what
 * sign-in, session and password checks read.
 */
export async function resolvePolicy(
  db: IamDatabase,
  organizationId: string,
  application: string | null = null,
): Promise<EffectivePolicy> {
  assertApplication(application);
  const rows = await db
    .select()
    .from(policy)
    .where(
      and(
        eq(policy.organizationId, organizationId),
        application === null
          ? isNull(policy.application)
          : or(isNull(policy.application), eq(policy.application, application)),
      ),
    );
  const customer = toLevel(
    organizationId,
    null,
    rows.find((row) => row.application === null),
  );
  const own =
    application === null
      ? customer
      : toLevel(
          organizationId,
          application,
          rows.find((row) => row.application === application),
        );
  const resolved = layerPolicy(customer.overrides, application === null ? null : own.overrides);
  return { level: own, resolved, values: policyValuesOf(resolved) };
}

/** Refuses a value set at a level no check reads it at. Removing an override (`null`) is always allowed. */
function assertValuesRead(
  application: PolicyApplication | null,
  patch: Readonly<Record<string, PolicyValue | null>>,
): void {
  const fields = Object.entries(patch)
    .filter(
      ([field, value]) => value !== null && isPolicyField(field) && !isReadAt(field, application),
    )
    .map(([field]) => field);
  if (fields.length > 0) {
    throw new PolicyError(
      'value-not-read',
      `Nothing reads ${fields.join(', ')} at the ${application ?? 'customer'} level.`,
      fields,
    );
  }
}

export interface SavePolicyInput {
  organizationId: string;
  application: string | null;
  /** A value sets the override at this level. `null` removes it, so the level above applies again. */
  patch: Readonly<Record<string, PolicyValue | null>>;
  /** The version the caller read: 0 for a level that was never saved. */
  expectedVersion: number;
  /** Who made the change, for the row's own record. The product audits it separately. */
  updatedBy: string;
}

/**
 * Changes one level in one transaction and returns it, or `'conflict'` when its version is no
 * longer `expectedVersion` (including a first save that another caller made first). The version
 * check and the write are one step, so two saves cannot both succeed.
 */
export async function savePolicyLevel(
  db: IamDatabase,
  input: SavePolicyInput,
): Promise<PolicyLevel | 'conflict'> {
  const { organizationId, application } = input;
  assertApplication(application);
  const issues = checkPolicyPatch(input.patch);
  if (issues.length > 0) {
    throw new PolicyError('value-invalid', issues.map((issue) => issue.field).join(', '));
  }
  assertValuesRead(application, input.patch);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(policy)
      .where(levelWhere(organizationId, application))
      .for('update');
    if ((row?.version ?? 0) !== input.expectedVersion) {
      return 'conflict';
    }
    const overrides = applyPolicyPatch(
      toLevel(organizationId, application, row).overrides,
      input.patch,
    ) as Record<string, number | boolean>;
    const now = new Date();
    if (row) {
      const [updated] = await tx
        .update(policy)
        .set({ overrides, version: row.version + 1, updatedAt: now, updatedBy: input.updatedBy })
        .where(and(levelWhere(organizationId, application), eq(policy.version, row.version)))
        .returning();
      return updated ? toLevel(organizationId, application, updated) : 'conflict';
    }
    const [owner] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, organizationId));
    if (!owner) {
      throw new PolicyError('organisation-missing', 'The organisation was not found.');
    }
    const [inserted] = await tx
      .insert(policy)
      .values({
        id: policyLevelId(organizationId, application),
        organizationId,
        application,
        overrides,
        version: 1,
        updatedAt: now,
        updatedBy: input.updatedBy,
      })
      .onConflictDoNothing()
      .returning();
    return inserted ? toLevel(organizationId, application, inserted) : 'conflict';
  });
}
