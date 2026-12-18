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
import type { FloorDirectory, IssuedFloorBadge } from './identity';

const SAVE_BADGES = permissionKey(badgesSave);
const EDIT_BADGES = permissionKey(badgesEdit);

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
  const made: { badge?: IssuedFloorBadge } = {};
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
    await revokeSurplus(deps, principal, { badge: made.badge, because: error });
    throw error;
  }
  if (made.badge && made.badge.issuedAt.toISOString() !== stored.issuedAt) {
    // Another call with this command id committed first: its badge stands, and this one is surplus.
    await revokeSurplus(deps, principal, { badge: made.badge, because: null });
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
  made: { badge?: IssuedFloorBadge },
): CommandDefinition<BadgeCommandBody, BadgeData> {
  return {
    module: 'access',
    name: 'issue-floor-badge',
    permission: { kind: 'catalogue', key: SAVE_BADGES },
    schema: badgeCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: badgeDataSchema,
    handle: async ({ auth, input, tx }) => {
      await requirePerson(tx, input.personId);
      const replaced = await holdsLiveBadge(floor, auth.tenantId, input.personId);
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
      if (!(await holdsLiveBadge(floor, auth.tenantId, input.personId))) {
        throw notFound();
      }
      try {
        await floor.revokeBadge({
          organizationId: auth.tenantId,
          userId: input.personId,
          revokedBy: loginId,
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      const revokedAt = stamp.at.toISOString();
      return {
        result: { userId: input.personId, revokedAt },
        auditedRows: [revokedRow(input.personId, revokedAt)],
      };
    },
  };
}

/** The person must be a user of the caller's tenant: row-level security hides every other. */
async function requirePerson(tx: AppDatabase, personId: string): Promise<void> {
  if (!(await findUser(tx, personId))) {
    throw notFound();
  }
}

/** Whether IAM says the person holds a badge now. */
async function holdsLiveBadge(
  floor: FloorDirectory,
  organizationId: string,
  personId: string,
): Promise<boolean> {
  try {
    return (await floor.readBadge({ organizationId, userId: personId })) !== null;
  } catch (error) {
    throw mapIdentity(error);
  }
}

/**
 * Revokes a badge the transaction did not keep. It never throws, so the caller's own answer stands:
 * a failure is reported, with the error that made the badge surplus, for an operator to finish.
 */
async function revokeSurplus(
  deps: AdminDeps,
  principal: AdminPrincipal,
  surplus: { badge: IssuedFloorBadge | undefined; because: unknown },
): Promise<void> {
  const { badge, because } = surplus;
  if (!badge || !principal.auth || !deps.floor) {
    return;
  }
  let failure: string | null = null;
  try {
    await deps.floor.revokeBadge({
      organizationId: principal.auth.tenantId,
      userId: badge.userId,
      revokedBy: principal.loginId,
    });
  } catch (error) {
    failure = messageOf(error);
  }
  if (failure !== null) {
    deps.report?.(
      `The badge could not be saved${because === null ? '' : ` (${messageOf(because)})`}, and the new badge of person ${badge.userId} could not be revoked: ${failure}. Revoke it in IAM.`,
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
