import type { AuditField } from '@loomtiq/audit';
import { permissionKey } from '@loomtiq/auth';
import {
  badgeDataSchema,
  issueBadgeSchema,
  revokeBadgeSchema,
  type BadgeData,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { executeCommand, type AuditedRow, type CommandDefinition } from '@loomtiq/write';
import {
  badgeCommandBody,
  badgeCommandSchema,
  revokedBadgeSchema,
  type BadgeCommandBody,
  type RevokedBadge,
} from '../domain/badges';
import { badgesEdit, badgesSave } from '../domain/permissions';
import { findUser } from '../infra/repository';
import {
  caller,
  guard,
  invalid,
  mapIdentity,
  notFound,
  type AdminDeps,
  type AdminPrincipal,
} from './admin';
import { requireStaffPerson } from './floor-person';
import type { FloorDirectory, IssuedFloorBadge } from './identity';

const SAVE_BADGES = permissionKey(badgesSave);
const EDIT_BADGES = permissionKey(badgesEdit);

/** What one issue made at IAM, kept outside the transaction so a failed one can be undone. */
interface MadeBadge {
  badge?: IssuedFloorBadge;
  /** IAM replaced a badge the person held, so a revoke of the new one leaves them with none. */
  replacedHeld?: boolean;
}

/** The issue answer. The QR text is null when the command id was used before: it is shown once. */
export type IssueBadgeResult = BadgeData & { qrPayload: string | null };

/**
 * Issues a badge to a person of the signed-in customer, or replaces the one they hold. The receipt
 * keeps the badge without its QR text, so a repeat of the same command returns the same badge with a
 * null QR text and makes no second badge. IAM commits on its own connection, so a badge that the
 * transaction did not keep is revoked again.
 */
export async function issueBadge(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ ['data']: IssueBadgeResult }> {
  guard(deps, principal, SAVE_BADGES);
  const floor = requireFloor(deps);
  const parsed = issueBadgeSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const made: MadeBadge = {};
  let stored: BadgeData;
  try {
    stored = (
      await executeCommand(
        caller(deps, principal),
        issueCommand(floor, principal.loginId, made),
        badgeCommandBody(parsed.data),
      )
    ).data;
  } catch (error) {
    await revokeSurplus(deps, principal, { made, because: error });
    throw error;
  }
  if (made.badge && made.badge.issuedAt.toISOString() !== stored.issuedAt) {
    // Another call with this command id committed first: its badge stands, and this one is surplus.
    await revokeSurplus(deps, principal, { made, because: null });
    return { ['data']: { ...stored, qrPayload: null } };
  }
  return { ['data']: { ...stored, qrPayload: made.badge?.qrPayload ?? null } };
}

/** Revokes the badge a person holds. A person with no badge, or one already revoked, is refused as not found. */
export async function revokeBadge(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ ['data']: RevokedBadge }> {
  guard(deps, principal, EDIT_BADGES);
  const floor = requireFloor(deps);
  const parsed = revokeBadgeSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  return executeCommand(
    caller(deps, principal),
    revokeCommand(floor, principal.loginId),
    badgeCommandBody(parsed.data),
  );
}

/** Without the port no badge route works: the same answer as a person that does not exist. */
function requireFloor(deps: AdminDeps): FloorDirectory {
  if (!deps.floor) {
    throw notFound();
  }
  return deps.floor;
}

function issueCommand(
  floor: FloorDirectory,
  loginId: string,
  made: MadeBadge,
): CommandDefinition<BadgeCommandBody, BadgeData> {
  return {
    module: 'access',
    name: 'issue-floor-badge',
    permission: { kind: 'catalogue', key: SAVE_BADGES },
    schema: badgeCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: badgeDataSchema,
    handle: async ({ auth, input, tx }) => {
      await requireStaffPerson(tx, input.personId, 'badge');
      const replaced = (await readLiveBadge(floor, auth.tenantId, input.personId)) !== null;
      made.replacedHeld = replaced;
      try {
        made.badge = await floor.issueBadge({
          organizationId: auth.tenantId,
          userId: input.personId,
          issuedBy: loginId,
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      const badge = toData(made.badge);
      const issueRow = issuedRow(badge);
      const replacedRow = revokedRow(input.personId, badge.issuedAt);
      return {
        result: badge,
        auditedRows: replaced ? [replacedRow, issueRow] : [issueRow],
      };
    },
  };
}

function revokeCommand(
  floor: FloorDirectory,
  loginId: string,
): CommandDefinition<BadgeCommandBody, RevokedBadge> {
  return {
    module: 'access',
    name: 'revoke-floor-badge',
    permission: { kind: 'catalogue', key: EDIT_BADGES },
    schema: badgeCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: revokedBadgeSchema,
    handle: async ({ auth, input, tx, stamp }) => {
      await requirePerson(tx, input.personId);
      // IAM answers a person with no badge as a success, so a second revoke with a new command id
      // would look done. Ask IAM whether a badge is held.
      const live = await readLiveBadge(floor, auth.tenantId, input.personId);
      if (!live) {
        throw notFound();
      }
      let outcome: 'revoked' | 'not-live';
      try {
        outcome = await floor.revokeBadge({
          organizationId: auth.tenantId,
          badgeId: live.badgeId,
          revokedBy: loginId,
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      // Another caller ended or replaced that badge since it was read.
      if (outcome === 'not-live') {
        throw notFound();
      }
      const revokedAt = stamp.at.toISOString();
      return {
        result: { userId: input.personId, revokedAt },
        auditedRows: [revokedRow(input.personId, revokedAt)],
      };
    },
  };
}

/**
 * The person must be a user of the caller's tenant: row-level security hides every other. A revoke
 * checks nothing more, so a badge that was issued can always be ended, even for an inactive person.
 */
async function requirePerson(tx: AppDatabase, personId: string): Promise<void> {
  if (!(await findUser(tx, personId))) {
    throw notFound();
  }
}

/** The badge IAM says the person holds now, or null. */
async function readLiveBadge(floor: FloorDirectory, organizationId: string, personId: string) {
  try {
    return await floor.readBadge({ organizationId, userId: personId });
  } catch (error) {
    throw mapIdentity(error);
  }
}

/**
 * Revokes the badge this call made, by its id, and only if it is still the live one: a badge that a
 * later call issued is never touched. It never throws, so the caller's own answer stands. It reports,
 * for an operator to finish, a revoke that failed, and a revoke that left the person with no badge
 * because the failed issue had replaced the one they held (the audit still says that one is active).
 */
async function revokeSurplus(
  deps: AdminDeps,
  principal: AdminPrincipal,
  surplus: { made: MadeBadge; because: unknown },
): Promise<void> {
  const { made, because } = surplus;
  const badge = made.badge;
  if (!badge || !principal.auth || !deps.floor) {
    return;
  }
  const cause = because === null ? '' : ` (${messageOf(because)})`;
  let outcome: 'revoked' | 'not-live';
  try {
    outcome = await deps.floor.revokeBadge({
      organizationId: principal.auth.tenantId,
      badgeId: badge.badgeId,
      revokedBy: principal.loginId,
    });
  } catch (error) {
    deps.report?.(
      `The badge could not be saved${cause}, and the new badge ${badge.badgeId} of person ${badge.userId} could not be revoked: ${messageOf(error)}. Revoke it in IAM.`,
    );
    return;
  }
  if (outcome === 'revoked' && made.replacedHeld) {
    deps.report?.(
      `The badge could not be saved${cause}. The new badge ${badge.badgeId} of person ${badge.userId} was revoked, but it had replaced the badge the person held, so they hold none now while the audit log still shows the old one as active. Issue a new badge.`,
    );
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toData(record: IssuedFloorBadge): BadgeData {
  return {
    userId: record.userId,
    issuedAt: record.issuedAt.toISOString(),
    expiresAt: record.expiresAt === null ? null : record.expiresAt.toISOString(),
  };
}

/** The audit row names the person and the expiry. The QR text is never audited. */
function issuedRow(badge: BadgeData): AuditedRow {
  const fields: AuditField[] = [
    { field: 'user_id', after: badge.userId },
    { field: 'issued_at', after: badge.issuedAt },
    { field: 'expires_at', after: badge.expiresAt },
    { field: 'state', after: 'active' },
  ];
  return { entity: 'badge', entityId: badge.userId, action: 'insert', branchId: null, fields };
}

function revokedRow(personId: string, revokedAt: string): AuditedRow {
  return {
    entity: 'badge',
    entityId: personId,
    action: 'update',
    branchId: null,
    fields: [
      { field: 'state', before: 'active', after: 'revoked' },
      { field: 'revoked_at', before: null, after: revokedAt },
    ],
  };
}
