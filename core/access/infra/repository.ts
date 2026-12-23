import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import { permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { userKinds, type UpdatePreferencesInput, type UserKind } from '@loomtiq/contracts';
import type { ActiveFocus, AssignmentRow } from '../domain/selection';
import type { StoredSessionEnd } from '../domain/session-state';
import {
  appUser,
  branchAccessRequest,
  browserSession,
  passwordIssue,
  role,
  rolePermission,
  scopeAssignment,
  userPreference,
} from './schema';

export interface UserRecord {
  id: string;
  tenantId: string;
  employeeCode: string;
  email: string | null;
  displayName: string;
  active: boolean;
  version: number;
  updatedAt: Date;
  updatedBy: string;
  focus: ActiveFocus;
  defaultBranchId: string | null;
  lastSignInAt: Date | null;
  /** The sign-in before `lastSignInAt`. */
  previousSignInAt: Date | null;
  /** The branch a request last worked in, kept when the branch is taken away. */
  lastBranchId: string | null;
  /** Its code and name, as the user could read them then. Null when that read failed. */
  lastBranchCode: string | null;
  lastBranchName: string | null;
  /** When a request last moved the user into a branch. */
  lastBranchAt: Date | null;
  /** Staff, or a supplier user who acts only for `partyId`. */
  userKind: UserKind;
  /** The supplier of a supplier user, else null. */
  partyId: string | null;
}

export interface AccessStamp {
  actorId: string;
  at: Date;
  version: number;
}

export interface SessionRecord {
  id: string;
  tenantId: string;
  userId: string;
  refreshTokenSeal: string;
  idTokenSeal: string;
  accessExpiresAt: Date;
  version: number;
  createdAt: Date;
  channel: string;
  keepSignedIn: boolean;
  lastActivityAt: Date;
  lockedAt: Date | null;
  endedAt: Date | null;
  endedReason: string | null;
}

/** Ids of the users who can sign in now, for the plan backfill. */
export async function listActiveUserIds(tx: AppDatabase): Promise<string[]> {
  const rows = await tx
    .select({ id: appUser.id })
    .from(appUser)
    .where(eq(appUser.active, true))
    .orderBy(asc(appUser.id));
  return rows.map((row) => row.id);
}

export async function countUsers(tx: AppDatabase): Promise<number> {
  const rows = await tx.select({ value: count() }).from(appUser);
  return Number(rows[0]?.value ?? 0);
}

export async function findUser(tx: AppDatabase, userId: string): Promise<UserRecord | null> {
  const rows = await tx.select().from(appUser).where(eq(appUser.id, userId)).limit(1);
  const row = rows[0];
  return row ? toUser(row) : null;
}

export async function insertUser(
  tx: AppDatabase,
  input: {
    tenantId: string;
    userId: string;
    loginId: string;
    displayName?: string;
    /** False for a person the plan had no seat for: the user exists, and cannot sign in. */
    active?: boolean;
  },
): Promise<UserRecord> {
  await tx.insert(appUser).values({
    id: input.userId,
    tenantId: input.tenantId,
    employeeCode: input.loginId,
    employeeCodeKey: employeeCodeKey(input.loginId),
    email: null,
    displayName: input.displayName ?? input.loginId,
    active: input.active ?? true,
    userKind: 'staff',
    partyId: null,
    createdBy: input.userId,
    updatedBy: input.userId,
    activeLevel: null,
    activeBranchId: null,
    activeCompanyId: null,
  });
  const created = await findUser(tx, input.userId);
  if (!created) {
    throw new Error('The user row was not visible after insert.');
  }
  return created;
}

/** The code and name of a branch, read while the user can still reach it. */
export interface BranchLabel {
  code: string;
  name: string;
}

/**
 * A focus on a branch also records it as the last branch worked in, with its
 * code and name, so the no-branch screen can name it after the user loses it. A focus with no branch
 * leaves the last one as it was. When the name could not be read the id and time are still kept,
 * and the previous name is cleared only if it belonged to another branch.
 */
function lastBranchOf(
  focus: ActiveFocus,
  label: BranchLabel | null,
  record = true,
): {
  lastBranchId?: string;
  lastBranchAt?: Date;
  lastBranchCode?: SQL | string | null;
  lastBranchName?: SQL | string | null;
} {
  if (!focus.branchId || !record) {
    return {};
  }
  const kept = (column: typeof appUser.lastBranchCode | typeof appUser.lastBranchName) =>
    sql`case when ${appUser.lastBranchId} = ${focus.branchId} then ${column} else null end`;
  return {
    lastBranchId: focus.branchId,
    lastBranchAt: new Date(),
    lastBranchCode: label ? label.code : kept(appUser.lastBranchCode),
    lastBranchName: label ? label.name : kept(appUser.lastBranchName),
  };
}

export async function saveActive(
  tx: AppDatabase,
  user: UserRecord,
  focus: ActiveFocus,
  label: BranchLabel | null = null,
  /** False for the default rule's own fallback on a first sign-in, which is not a branch worked in. */
  recordLast = true,
): Promise<void> {
  await tx
    .update(appUser)
    .set({
      activeLevel: focus.level,
      activeBranchId: focus.branchId,
      activeCompanyId: focus.companyId,
      ...lastBranchOf(focus, label, recordLast),
      updatedBy: user.id,
      updatedAt: new Date(),
      version: user.version + 1,
    })
    .where(eq(appUser.id, user.id));
}

/**
 * Records the branch a request was made in, so it becomes the next default (base-structure-plan
 * 2.5.2). Session bookkeeping like `recordSignIn`: it does not bump `version`, so two tabs on
 * different branches never make an administrator's edit of this user conflict.
 */
export async function saveLastBranch(
  tx: AppDatabase,
  userId: string,
  focus: ActiveFocus,
  label: BranchLabel | null = null,
): Promise<void> {
  await tx
    .update(appUser)
    .set({
      activeLevel: focus.level,
      activeBranchId: focus.branchId,
      activeCompanyId: focus.companyId,
      ...lastBranchOf(focus, label),
    })
    .where(eq(appUser.id, userId));
}

export async function listAssignments(tx: AppDatabase, userId: string): Promise<AssignmentRow[]> {
  const rows = await tx.select().from(scopeAssignment).where(eq(scopeAssignment.userId, userId));
  return rows.map((row) => ({
    id: row.id,
    level: asLevel(row.level),
    branchId: row.branchId,
    companyId: row.companyId,
    unitId: row.unitId,
    roleId: row.roleId,
  }));
}

export async function permissionKeys(tx: AppDatabase, roleId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ key: rolePermission.permissionKey })
    .from(rolePermission)
    .where(eq(rolePermission.roleId, roleId));
  return new Set(rows.map((row) => row.key));
}

export async function bootstrapOwner(
  tx: AppDatabase,
  input: {
    tenantId: string;
    userId: string;
    catalogue: PermissionCatalogue;
    stamp: AccessStamp;
  },
): Promise<{
  roleId: string;
  grants: { id: string; permissionKey: string }[];
  assignmentId: string;
}> {
  const roleId = uuidv7();
  const stamp = created(input.tenantId, input.stamp);
  await tx.insert(role).values({
    id: roleId,
    ...stamp,
    code: 'owner',
    name: 'Owner',
  });
  const grants: { id: string; permissionKey: string }[] = [];
  for (const permission of input.catalogue.grantable()) {
    const id = uuidv7();
    const key = permissionKey(permission);
    await tx.insert(rolePermission).values({
      id,
      ...stamp,
      roleId,
      permissionKey: key,
    });
    grants.push({ id, permissionKey: key });
  }
  const assignmentId = uuidv7();
  await tx.insert(scopeAssignment).values({
    id: assignmentId,
    ...stamp,
    userId: input.userId,
    roleId,
    level: 'corporate',
    branchId: null,
    companyId: null,
    unitId: null,
  });
  return { roleId, grants, assignmentId };
}

export async function saveActiveIfVersion(
  tx: AppDatabase,
  user: UserRecord,
  focus: ActiveFocus,
  stamp: AccessStamp,
  label: BranchLabel | null = null,
): Promise<UserRecord | null> {
  const rows = await tx
    .update(appUser)
    .set({
      activeLevel: focus.level,
      activeBranchId: focus.branchId,
      activeCompanyId: focus.companyId,
      ...lastBranchOf(focus, label),
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: stamp.version,
    })
    .where(and(eq(appUser.id, user.id), eq(appUser.version, user.version)))
    .returning();
  const row = rows[0];
  return row ? toUser(row) : null;
}

export async function insertSession(
  tx: AppDatabase,
  input: {
    id: string;
    tenantId: string;
    userId: string;
    refreshTokenSeal: string;
    idTokenSeal: string;
    accessExpiresAt: Date;
    channel: string;
    keepSignedIn: boolean;
    at: Date;
  },
): Promise<void> {
  await tx.insert(browserSession).values({
    id: input.id,
    tenantId: input.tenantId,
    userId: input.userId,
    refreshTokenSeal: input.refreshTokenSeal,
    idTokenSeal: input.idTokenSeal,
    accessExpiresAt: input.accessExpiresAt,
    channel: input.channel,
    keepSignedIn: input.keepSignedIn,
    createdAt: input.at,
    lastActivityAt: input.at,
    createdBy: input.userId,
    updatedBy: input.userId,
  });
}

/**
 * Holds the user's row until the transaction ends, so two sign-ins of one person take turns: each
 * ends the live sessions of its channel and then starts its own, and exactly one stays.
 */
export async function lockUserRow(tx: AppDatabase, userId: string): Promise<void> {
  await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.id, userId)).for('update');
}

/**
 * Ends the open sessions of the user and channel. Lock them first (`lockOpenSessionsOfChannel`), to
 * read the refresh tokens they hold.
 */
export async function endLiveSessionsOfChannel(
  tx: AppDatabase,
  input: { userId: string; channel: string; reason: StoredSessionEnd; at: Date },
): Promise<void> {
  await tx
    .update(browserSession)
    .set(endedValues(input.reason, input.at))
    .where(
      and(
        eq(browserSession.userId, input.userId),
        eq(browserSession.channel, input.channel),
        isNull(browserSession.endedAt),
      ),
    );
}

/**
 * An ended session keeps its row, so its next call can be told why. It also keeps the sealed refresh
 * token until IAM has ended that token (`forgetEndedTokens`): if IAM fails or the server stops in
 * between, the session pass finds the token here.
 */
function endedValues(reason: StoredSessionEnd, at: Date) {
  return {
    endedAt: at,
    endedReason: reason,
    idTokenSeal: '',
    updatedAt: at,
  };
}

/** The reasons whose row is only kept for its token: these people know why their session ended. */
const REASONS_NOT_KEPT = ['signed-out', 'refresh-failed'] as const satisfies StoredSessionEnd[];

/**
 * The rows of these ended sessions no longer hold their refresh tokens: IAM has ended them, or their
 * seals cannot be read.
 */
export async function forgetEndedTokens(
  tx: AppDatabase,
  sessionIds: readonly string[],
): Promise<void> {
  const isEndedOne = and(
    inArray(browserSession.id, [...sessionIds]),
    isNotNull(browserSession.endedAt),
  );
  await tx
    .delete(browserSession)
    .where(and(isEndedOne, inArray(browserSession.endedReason, [...REASONS_NOT_KEPT])));
  await tx.update(browserSession).set({ refreshTokenSeal: '' }).where(isEndedOne);
}

/** Ended sessions whose refresh token IAM may not have ended yet, by id, after `afterId`. */
export async function listEndedHoldingToken(
  tx: AppDatabase,
  page: SessionPage,
): Promise<SessionRecord[]> {
  const rows = await tx
    .select()
    .from(browserSession)
    .where(
      and(
        isNotNull(browserSession.endedAt),
        ne(browserSession.refreshTokenSeal, ''),
        afterCursor(page),
      ),
    )
    .orderBy(browserSession.id)
    .limit(page.limit);
  return rows.map(toSession);
}

/** Sessions begun at or before `startedBy` that nobody has ended, with the person's code, by id. */
export async function listOpenStartedBy(
  tx: AppDatabase,
  startedBy: Date,
  page: SessionPage,
): Promise<{ session: SessionRecord; employeeCode: string }[]> {
  const rows = await tx
    .select({ session: browserSession, employeeCode: appUser.employeeCode })
    .from(browserSession)
    .innerJoin(appUser, eq(appUser.id, browserSession.userId))
    .where(
      and(
        isNull(browserSession.endedAt),
        lte(browserSession.createdAt, startedBy),
        afterCursor(page),
      ),
    )
    .orderBy(browserSession.id)
    .limit(page.limit);
  return rows.map((row) => ({
    session: toSession(row.session),
    employeeCode: row.employeeCode,
  }));
}

/** One page of sessions in id order. `afterId` is null for the first. */
export interface SessionPage {
  afterId: string | null;
  limit: number;
}

function afterCursor(page: SessionPage) {
  return page.afterId === null ? undefined : gt(browserSession.id, page.afterId);
}

/** True when this call ended it. False when it had ended already, so only one caller records the end. */
export async function endSession(
  tx: AppDatabase,
  sessionId: string,
  reason: StoredSessionEnd,
  at: Date,
): Promise<boolean> {
  const rows = await tx
    .update(browserSession)
    .set(endedValues(reason, at))
    .where(and(eq(browserSession.id, sessionId), isNull(browserSession.endedAt)))
    .returning({ id: browserSession.id });
  return rows.length > 0;
}

/**
 * Ends a session whose refresh failed, holding the token to end at IAM. The caller has locked the row.
 * Keep it one update: a second one in the same transaction repeats the foreign-key check on the
 * user's row, and a sign-in that holds that row while it waits for this session would deadlock.
 */
export async function endUnrefreshedSession(
  tx: AppDatabase,
  sessionId: string,
  input: { refreshTokenSeal: string; at: Date },
): Promise<void> {
  await tx
    .update(browserSession)
    .set({
      ...endedValues('refresh-failed', input.at),
      refreshTokenSeal: input.refreshTokenSeal,
    })
    .where(eq(browserSession.id, sessionId));
}

/** True when this call locked it. */
export async function lockSessionScreen(
  tx: AppDatabase,
  sessionId: string,
  at: Date,
): Promise<boolean> {
  const rows = await tx
    .update(browserSession)
    .set({ lockedAt: at, updatedAt: at })
    .where(
      and(
        eq(browserSession.id, sessionId),
        isNull(browserSession.endedAt),
        isNull(browserSession.lockedAt),
      ),
    )
    .returning({ id: browserSession.id });
  return rows.length > 0;
}

/** True when this call unlocked it. Idle time counts again from `at`. */
export async function unlockSessionScreen(
  tx: AppDatabase,
  sessionId: string,
  at: Date,
): Promise<boolean> {
  const rows = await tx
    .update(browserSession)
    .set({
      lockedAt: null,
      lastActivityAt: at,
      updatedAt: at,
    })
    .where(
      and(
        eq(browserSession.id, sessionId),
        isNull(browserSession.endedAt),
        isNotNull(browserSession.lockedAt),
      ),
    )
    .returning({ id: browserSession.id });
  return rows.length > 0;
}

/**
 * A heartbeat: idle time counts again from `at`. It never touches a locked or ended session, so a
 * heartbeat cannot unlock one. A beat within `minGapMs` of the last is not written.
 */
export async function touchSession(
  tx: AppDatabase,
  sessionId: string,
  at: Date,
  minGapMs: number,
): Promise<void> {
  await tx
    .update(browserSession)
    .set({ lastActivityAt: at })
    .where(
      and(
        eq(browserSession.id, sessionId),
        isNull(browserSession.endedAt),
        isNull(browserSession.lockedAt),
        lt(browserSession.lastActivityAt, new Date(at.getTime() - minGapMs)),
      ),
    );
}

/**
 * Removes ended sessions nobody can still present: their cookie has expired. A refresh token that such
 * a row still holds has run out by then too: IAM gives it no longer life than the cookie.
 */
export async function deleteEndedSessionsBefore(tx: AppDatabase, before: Date): Promise<void> {
  await tx
    .delete(browserSession)
    .where(and(isNotNull(browserSession.endedAt), lt(browserSession.endedAt, before)));
}

export async function findSession(
  tx: AppDatabase,
  sessionId: string,
  userId: string,
): Promise<SessionRecord | null> {
  const rows = await tx
    .select()
    .from(browserSession)
    .where(and(eq(browserSession.id, sessionId), eq(browserSession.userId, userId)))
    .limit(1);
  const row = rows[0];
  return row ? toSession(row) : null;
}

/** Holds the row until the transaction ends so only one refresh spends the token. */
export async function lockSession(
  tx: AppDatabase,
  sessionId: string,
  userId: string,
): Promise<SessionRecord | null> {
  const rows = await tx
    .select()
    .from(browserSession)
    .where(and(eq(browserSession.id, sessionId), eq(browserSession.userId, userId)))
    .limit(1)
    .for('update');
  const row = rows[0];
  return row ? toSession(row) : null;
}

export async function updateSession(
  tx: AppDatabase,
  session: SessionRecord,
  input: { refreshTokenSeal: string; idTokenSeal: string; accessExpiresAt: Date },
): Promise<void> {
  await tx
    .update(browserSession)
    .set({
      refreshTokenSeal: input.refreshTokenSeal,
      idTokenSeal: input.idTokenSeal,
      accessExpiresAt: input.accessExpiresAt,
      updatedBy: session.userId,
      updatedAt: new Date(),
      version: session.version + 1,
    })
    .where(eq(browserSession.id, session.id));
}

/** Removes an ended session whose refresh token IAM has ended. One that still holds its token stays. */
export async function deleteSettledSession(tx: AppDatabase, sessionId: string): Promise<void> {
  await tx
    .delete(browserSession)
    .where(
      and(
        eq(browserSession.id, sessionId),
        isNotNull(browserSession.endedAt),
        eq(browserSession.refreshTokenSeal, ''),
      ),
    );
}

/** The user's browser sessions that have not been marked ended. */
export async function listOpenSessions(tx: AppDatabase, userId: string): Promise<SessionRecord[]> {
  const rows = await tx
    .select()
    .from(browserSession)
    .where(and(eq(browserSession.userId, userId), isNull(browserSession.endedAt)));
  return rows.map(toSession);
}

/**
 * Holds the open sessions of the user and channel until the transaction ends. A refresh in flight
 * holds its row until it has stored the new token, so the tokens read here are the newest.
 */
export async function lockOpenSessionsOfChannel(
  tx: AppDatabase,
  userId: string,
  channel: string,
): Promise<SessionRecord[]> {
  const rows = await tx
    .select()
    .from(browserSession)
    .where(
      and(
        eq(browserSession.userId, userId),
        eq(browserSession.channel, channel),
        isNull(browserSession.endedAt),
      ),
    )
    .orderBy(browserSession.id)
    .for('update');
  return rows.map(toSession);
}

/** Removes these sessions of the user that have not been marked ended. Returns the ids it removed. */
export async function deleteOpenSessions(
  tx: AppDatabase,
  userId: string,
  sessionIds: readonly string[],
): Promise<string[]> {
  if (sessionIds.length === 0) {
    return [];
  }
  const rows = await tx
    .delete(browserSession)
    .where(
      and(
        eq(browserSession.userId, userId),
        inArray(browserSession.id, [...sessionIds]),
        isNull(browserSession.endedAt),
      ),
    )
    .returning({ id: browserSession.id });
  return rows.map((row) => row.id);
}

export interface RoleRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  active: boolean;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export interface AssignmentView extends AssignmentRow {
  /** Level, code and name of the unit of a `unit` assignment, filled by the admin read. */
  unit?: {
    level: 'division' | 'region_zone' | 'region' | 'zone';
    code: string | null;
    name: string | null;
  };
  userId: string;
  roleCode: string;
  roleName: string;
}

export interface GrantRow {
  id: string;
  roleId: string;
  permissionKey: string;
}

export interface AssignmentDraft {
  level: AssignmentRow['level'];
  roleId: string;
  branchId: string | null;
  companyId: string | null;
  unitId: string | null;
}

export interface AssignmentChange {
  inserted: AssignmentRow[];
  deleted: AssignmentRow[];
}

export interface GrantChange {
  inserted: GrantRow[];
  deleted: GrantRow[];
}

export interface DirectoryListFilter<Sort extends string> {
  active: boolean;
  search?: string;
  page: number;
  pageSize: number;
  sortField: Sort;
  sortDirection: 'asc' | 'desc';
}

export interface DirectoryPage<T> {
  rows: T[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

export type UserListFilter = DirectoryListFilter<string>;

export type RoleListFilter = DirectoryListFilter<string>;

export async function findRole(tx: AppDatabase, roleId: string): Promise<RoleRecord | null> {
  const rows = await tx.select().from(role).where(eq(role.id, roleId)).limit(1);
  const row = rows[0];
  return row ? toRole(row) : null;
}

export async function findRoles(
  tx: AppDatabase,
  roleIds: readonly string[],
): Promise<RoleRecord[]> {
  if (roleIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select()
    .from(role)
    .where(inArray(role.id, [...roleIds]));
  return rows.map(toRole);
}

export async function listUsers(
  tx: AppDatabase,
  filter: UserListFilter,
): Promise<DirectoryPage<UserRecord>> {
  const matched = userSearch(tx, filter.search);
  const [counted] = await tx
    .select({
      activeCount: sql<number>`count(*) filter (where ${appUser.active})`.mapWith(Number),
      inactiveCount: sql<number>`count(*) filter (where not ${appUser.active})`.mapWith(Number),
    })
    .from(appUser)
    .where(matched);
  const counts = {
    activeCount: counted?.activeCount ?? 0,
    inactiveCount: counted?.inactiveCount ?? 0,
  };
  const column =
    filter.sortField === 'employeeCode'
      ? appUser.employeeCode
      : filter.sortField === 'email'
        ? appUser.email
        : filter.sortField === 'updatedAt'
          ? appUser.updatedAt
          : appUser.displayName;
  const rows = await tx
    .select()
    .from(appUser)
    .where(and(matched, eq(appUser.active, filter.active)))
    .orderBy(filter.sortDirection === 'desc' ? desc(column) : asc(column), asc(appUser.id))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return pageOf(rows.map(toUser), filter.active, counts);
}

export async function listRoles(
  tx: AppDatabase,
  filter: RoleListFilter,
): Promise<DirectoryPage<RoleRecord>> {
  const matched = roleSearch(filter.search);
  const [counted] = await tx
    .select({
      activeCount: sql<number>`count(*) filter (where ${role.active})`.mapWith(Number),
      inactiveCount: sql<number>`count(*) filter (where not ${role.active})`.mapWith(Number),
    })
    .from(role)
    .where(matched);
  const counts = {
    activeCount: counted?.activeCount ?? 0,
    inactiveCount: counted?.inactiveCount ?? 0,
  };
  const column =
    filter.sortField === 'name'
      ? role.name
      : filter.sortField === 'updatedAt'
        ? role.updatedAt
        : role.code;
  const rows = await tx
    .select()
    .from(role)
    .where(and(matched, eq(role.active, filter.active)))
    .orderBy(filter.sortDirection === 'desc' ? desc(column) : asc(column), asc(role.id))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return pageOf(rows.map(toRole), filter.active, counts);
}

export async function listAssignmentViews(
  tx: AppDatabase,
  userIds: readonly string[],
): Promise<AssignmentView[]> {
  if (userIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      id: scopeAssignment.id,
      userId: scopeAssignment.userId,
      level: scopeAssignment.level,
      branchId: scopeAssignment.branchId,
      companyId: scopeAssignment.companyId,
      unitId: scopeAssignment.unitId,
      roleId: scopeAssignment.roleId,
      roleCode: role.code,
      roleName: role.name,
    })
    .from(scopeAssignment)
    .innerJoin(role, eq(role.id, scopeAssignment.roleId))
    .where(inArray(scopeAssignment.userId, [...userIds]));
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    level: asLevel(row.level),
    branchId: row.branchId,
    companyId: row.companyId,
    unitId: row.unitId,
    roleId: row.roleId,
    roleCode: row.roleCode,
    roleName: row.roleName,
  }));
}

export async function listGrants(tx: AppDatabase, roleIds: readonly string[]): Promise<GrantRow[]> {
  if (roleIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      id: rolePermission.id,
      roleId: rolePermission.roleId,
      permissionKey: rolePermission.permissionKey,
    })
    .from(rolePermission)
    .where(inArray(rolePermission.roleId, [...roleIds]));
  return rows;
}

/** Active users with at least one assignment to each role. A user counts once per role. */
export async function countRoleUsers(
  tx: AppDatabase,
  roleIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (roleIds.length === 0) {
    return counts;
  }
  const rows = await tx
    .select({
      roleId: scopeAssignment.roleId,
      value: sql<number>`count(distinct ${appUser.id})`.mapWith(Number),
    })
    .from(scopeAssignment)
    .innerJoin(appUser, eq(appUser.id, scopeAssignment.userId))
    .where(and(inArray(scopeAssignment.roleId, [...roleIds]), eq(appUser.active, true)))
    .groupBy(scopeAssignment.roleId);
  for (const row of rows) {
    counts.set(row.roleId, row.value);
  }
  return counts;
}

export interface RolePerson {
  id: string;
  displayName: string;
  employeeCode: string;
}

/** The first `limit` active users who hold the role, by name, and how many hold it in all. */
export async function listRolePeople(
  tx: AppDatabase,
  roleId: string,
  limit: number,
): Promise<{ total: number; people: RolePerson[] }> {
  const holders = tx
    .selectDistinct({ userId: scopeAssignment.userId })
    .from(scopeAssignment)
    .where(eq(scopeAssignment.roleId, roleId));
  const active = and(eq(appUser.active, true), inArray(appUser.id, holders));
  const people = await tx
    .select({
      id: appUser.id,
      displayName: appUser.displayName,
      employeeCode: appUser.employeeCode,
    })
    .from(appUser)
    .where(active)
    .orderBy(asc(appUser.displayName), asc(appUser.employeeCodeKey))
    .limit(limit);
  const totals = await tx.select({ value: count() }).from(appUser).where(active);
  return { total: totals[0]?.value ?? 0, people };
}

/**
 * Active users who hold every key in `keys` through one active role at a corporate assignment. A session carries the
 * permissions of a single role, so keys spread over two roles of one user do not count: that
 * user could never use them together. A user counts once.
 */
export async function countActiveGrantHolders(
  tx: AppDatabase,
  keys: string | readonly string[],
): Promise<number> {
  const wanted = typeof keys === 'string' ? [keys] : [...new Set(keys)];
  if (wanted.length === 0) {
    return 0;
  }
  const rows = await tx
    .select({ userId: appUser.id, roleId: role.id })
    .from(appUser)
    .innerJoin(scopeAssignment, eq(scopeAssignment.userId, appUser.id))
    .innerJoin(role, eq(role.id, scopeAssignment.roleId))
    .innerJoin(
      rolePermission,
      and(eq(rolePermission.roleId, role.id), inArray(rolePermission.permissionKey, wanted)),
    )
    .where(
      and(
        eq(appUser.active, true),
        eq(role.active, true),
        // Only a corporate assignment may administer users, so only it keeps the tenant managed.
        eq(scopeAssignment.level, 'corporate'),
      ),
    )
    .groupBy(appUser.id, role.id)
    .having(sql`count(distinct ${rolePermission.permissionKey}) = ${wanted.length}`);
  return new Set(rows.map((row) => row.userId)).size;
}

export async function insertAdminUser(
  tx: AppDatabase,
  input: {
    id: string;
    employeeCode: string;
    email: string | null;
    displayName: string;
    defaultBranchId?: string | null;
    /** Staff unless a supplier is invited; a supplier user always has its party. */
    userKind?: UserKind;
    partyId?: string | null;
    stamp: WriteStamp;
  },
): Promise<UserRecord> {
  await tx.insert(appUser).values({
    userKind: input.userKind ?? 'staff',
    partyId: input.partyId ?? null,
    defaultBranchId: input.defaultBranchId ?? null,
    id: input.id,
    employeeCode: input.employeeCode,
    employeeCodeKey: employeeCodeKey(input.employeeCode),
    email: input.email,
    displayName: input.displayName,
    active: true,
    activeLevel: null,
    activeBranchId: null,
    activeCompanyId: null,
    ...stampInsert(input.stamp),
  });
  const created = await findUser(tx, input.id);
  if (!created) {
    throw new Error('The user row was not visible after insert.');
  }
  return created;
}

export async function saveUserProfileIfVersion(
  tx: AppDatabase,
  user: UserRecord,
  input: { email: string | null; displayName: string },
  stamp: WriteStamp,
): Promise<UserRecord | null> {
  const rows = await tx
    .update(appUser)
    .set({
      email: input.email,
      displayName: input.displayName,
      ...stampUpdate(stamp),
    })
    .where(and(eq(appUser.id, user.id), eq(appUser.version, user.version)))
    .returning();
  const row = rows[0];
  return row ? toUser(row) : null;
}

/** The employee code as it is compared: without surrounding space or case. */
export function employeeCodeKey(employeeCode: string): string {
  return employeeCode.trim().toLowerCase();
}

/** True when the tenant already has a user with this employee code, ignoring case. */
export async function employeeCodeTaken(tx: AppDatabase, employeeCode: string): Promise<boolean> {
  const rows = await tx
    .select({ id: appUser.id })
    .from(appUser)
    .where(eq(appUser.employeeCodeKey, employeeCodeKey(employeeCode)))
    .limit(1);
  return rows.length > 0;
}

export interface PasswordIssueRecord {
  id: string;
  tenantId: string;
  userId: string;
  reason: 'first' | 'reset';
  checkedBy: string;
  checkMethod: string;
  checkedAt: Date;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

/** Records one temporary-password issue and the identity check behind it. Rows are only inserted. */
export async function insertPasswordIssue(
  tx: AppDatabase,
  input: {
    userId: string;
    reason: 'first' | 'reset';
    checkedBy: string;
    checkMethod: string;
    checkedAt: Date;
    stamp: WriteStamp;
  },
): Promise<PasswordIssueRecord> {
  const rows = await tx
    .insert(passwordIssue)
    .values({
      userId: input.userId,
      reason: input.reason,
      checkedBy: input.checkedBy,
      checkMethod: input.checkMethod,
      checkedAt: input.checkedAt,
      ...stampInsert(input.stamp),
    })
    .returning();
  const row = rows[0];
  if (!row) {
    throw new Error('The password issue row was not returned after insert.');
  }
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    reason: input.reason,
    checkedBy: row.checkedBy,
    checkMethod: row.checkMethod,
    checkedAt: row.checkedAt,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

export async function saveUserActiveIfVersion(
  tx: AppDatabase,
  user: UserRecord,
  active: boolean,
  stamp: WriteStamp,
): Promise<UserRecord | null> {
  const rows = await tx
    .update(appUser)
    .set({ active, ...stampUpdate(stamp) })
    .where(and(eq(appUser.id, user.id), eq(appUser.version, user.version)))
    .returning();
  const row = rows[0];
  return row ? toUser(row) : null;
}

export async function saveDefaultBranchIfVersion(
  tx: AppDatabase,
  user: UserRecord,
  branchId: string | null,
  stamp: WriteStamp,
): Promise<UserRecord | null> {
  const rows = await tx
    .update(appUser)
    .set({ defaultBranchId: branchId, ...stampUpdate(stamp) })
    .where(and(eq(appUser.id, user.id), eq(appUser.version, user.version)))
    .returning();
  const row = rows[0];
  return row ? toUser(row) : null;
}

/**
 * Notes a successful sign-in. It is a record of what happened, not an edit of the user, so it
 * leaves `version` alone: an administrator's open edit must not turn stale because the user signed in.
 */
export async function recordSignIn(tx: AppDatabase, userId: string, at: Date): Promise<void> {
  // Session bookkeeping, unaudited like `saveActive`: it records what happened, it changes no master.
  // The sign-in being replaced is kept, so the home page can say when the user was last here before this.
  const current = await findUser(tx, userId);
  await tx
    .update(appUser)
    .set({ previousSignInAt: current?.lastSignInAt ?? null, lastSignInAt: at })
    .where(eq(appUser.id, userId));
}

/** Display names by user id, for turning an actor id into a name. Unknown ids are absent. */
export async function findUserNames(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ id: appUser.id, name: appUser.displayName })
    .from(appUser)
    .where(inArray(appUser.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Employee code and display name by user id, for naming whom an audit event is about. Unknown ids are absent. */
export async function findUserIdentities(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<Map<string, { employeeCode: string; displayName: string }>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      id: appUser.id,
      employeeCode: appUser.employeeCode,
      displayName: appUser.displayName,
    })
    .from(appUser)
    .where(inArray(appUser.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** Display names by employee code, compared without case. Unknown codes are absent. */
export async function findUserNamesByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<Map<string, string>> {
  if (codes.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ key: appUser.employeeCodeKey, name: appUser.displayName })
    .from(appUser)
    .where(inArray(appUser.employeeCodeKey, [...new Set(codes.map(employeeCodeKey))]));
  return new Map(rows.map((row) => [row.key, row.name]));
}

/** Role codes by role id. Unknown ids are absent. */
export async function findRoleCodes(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ id: role.id, code: role.code })
    .from(role)
    .where(inArray(role.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row.code]));
}

export async function insertRoleRecord(
  tx: AppDatabase,
  input: { id: string; code: string; name: string; stamp: WriteStamp },
): Promise<RoleRecord> {
  await tx.insert(role).values({
    id: input.id,
    code: input.code,
    name: input.name,
    active: true,
    ...stampInsert(input.stamp),
  });
  const created = await findRole(tx, input.id);
  if (!created) {
    throw new Error('The role row was not visible after insert.');
  }
  return created;
}

export async function saveRoleNameIfVersion(
  tx: AppDatabase,
  current: RoleRecord,
  name: string,
  stamp: WriteStamp,
): Promise<RoleRecord | null> {
  const rows = await tx
    .update(role)
    .set({ name, ...stampUpdate(stamp) })
    .where(and(eq(role.id, current.id), eq(role.version, current.version)))
    .returning();
  const row = rows[0];
  return row ? toRole(row) : null;
}

export async function saveRoleActiveIfVersion(
  tx: AppDatabase,
  current: RoleRecord,
  active: boolean,
  stamp: WriteStamp,
): Promise<RoleRecord | null> {
  const rows = await tx
    .update(role)
    .set({ active, ...stampUpdate(stamp) })
    .where(and(eq(role.id, current.id), eq(role.version, current.version)))
    .returning();
  const row = rows[0];
  return row ? toRole(row) : null;
}

export async function replaceAssignments(
  tx: AppDatabase,
  userId: string,
  desired: readonly AssignmentDraft[],
  stamp: WriteStamp,
): Promise<AssignmentChange> {
  const current = await listAssignments(tx, userId);
  const currentByKey = new Map(current.map((row) => [assignmentKey(row), row]));
  const pending = new Map(desired.map((row) => [assignmentKey(row), row]));
  const deleted: AssignmentRow[] = [];
  const inserted: AssignmentRow[] = [];
  for (const [key, row] of currentByKey) {
    const next = pending.get(key);
    if (next && next.roleId === row.roleId) {
      pending.delete(key);
      continue;
    }
    await tx.delete(scopeAssignment).where(eq(scopeAssignment.id, row.id));
    deleted.push(row);
    if (next) {
      inserted.push(await insertAssignment(tx, userId, next, stamp));
      pending.delete(key);
    }
  }
  for (const next of pending.values()) {
    inserted.push(await insertAssignment(tx, userId, next, stamp));
  }
  return { inserted, deleted };
}

export async function replaceGrants(
  tx: AppDatabase,
  roleId: string,
  keys: readonly string[],
  stamp: WriteStamp,
): Promise<GrantChange> {
  const current = await listGrants(tx, [roleId]);
  const wanted = new Set(keys);
  const present = new Set(current.map((row) => row.permissionKey));
  const deleted = current.filter((row) => !wanted.has(row.permissionKey));
  for (const row of deleted) {
    await tx.delete(rolePermission).where(eq(rolePermission.id, row.id));
  }
  const inserted: GrantRow[] = [];
  for (const key of keys) {
    if (present.has(key)) {
      continue;
    }
    const id = uuidv7();
    await tx.insert(rolePermission).values({
      id,
      roleId,
      permissionKey: key,
      ...stampInsert(stamp),
    });
    inserted.push({ id, roleId, permissionKey: key });
  }
  return { inserted, deleted };
}

export async function deleteBrowserSessions(tx: AppDatabase, userId: string): Promise<void> {
  await tx.delete(browserSession).where(eq(browserSession.userId, userId));
}

/** Ends the user's browser sessions except the one they are using. */
export async function deleteOtherBrowserSessions(
  tx: AppDatabase,
  userId: string,
  keepSessionId: string,
): Promise<void> {
  await tx
    .delete(browserSession)
    .where(and(eq(browserSession.userId, userId), ne(browserSession.id, keepSessionId)));
}

export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (
      typeof current === 'object' &&
      current !== null &&
      'code' in current &&
      (current as { code?: unknown }).code === '23505'
    ) {
      return true;
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

function created(tenantId: string, stamp: AccessStamp) {
  return {
    tenantId,
    createdBy: stamp.actorId,
    createdAt: stamp.at,
    updatedBy: stamp.actorId,
    updatedAt: stamp.at,
    version: stamp.version,
  };
}

function toSession(row: typeof browserSession.$inferSelect): SessionRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    refreshTokenSeal: row.refreshTokenSeal,
    idTokenSeal: row.idTokenSeal,
    accessExpiresAt: row.accessExpiresAt,
    version: row.version,
    createdAt: row.createdAt,
    channel: row.channel,
    keepSignedIn: row.keepSignedIn,
    lastActivityAt: row.lastActivityAt,
    lockedAt: row.lockedAt,
    endedAt: row.endedAt,
    endedReason: row.endedReason,
  };
}

function toUser(row: typeof appUser.$inferSelect): UserRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    employeeCode: row.employeeCode,
    email: row.email,
    displayName: row.displayName,
    active: row.active,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    defaultBranchId: row.defaultBranchId,
    lastSignInAt: row.lastSignInAt,
    previousSignInAt: row.previousSignInAt,
    lastBranchId: row.lastBranchId,
    lastBranchCode: row.lastBranchCode,
    lastBranchName: row.lastBranchName,
    lastBranchAt: row.lastBranchAt,
    userKind: asUserKind(row.userKind),
    partyId: row.partyId,
    focus: {
      level: row.activeLevel === null ? null : asLevel(row.activeLevel),
      branchId: row.activeBranchId,
      companyId: row.activeCompanyId,
    },
  };
}

function asUserKind(value: string): UserKind {
  for (const kind of userKinds) {
    if (kind === value) {
      return kind;
    }
  }
  throw new Error(`Unknown user kind ${value}.`);
}

function asLevel(value: string): AssignmentRow['level'] {
  if (value === 'branch' || value === 'company' || value === 'unit' || value === 'corporate') {
    return value;
  }
  throw new Error(`Unknown assignment level ${value}.`);
}

function toRole(row: typeof role.$inferSelect): RoleRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    code: row.code,
    name: row.name,
    active: row.active,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function userSearch(tx: AppDatabase, search: string | undefined): SQL | undefined {
  const pattern = likePattern(search);
  if (!pattern) {
    return undefined;
  }
  const roleHits = tx
    .select({ userId: scopeAssignment.userId })
    .from(scopeAssignment)
    .innerJoin(role, eq(role.id, scopeAssignment.roleId))
    .where(ilike(role.code, pattern));
  return or(
    ilike(appUser.displayName, pattern),
    ilike(appUser.employeeCode, pattern),
    ilike(appUser.email, pattern),
    inArray(appUser.id, roleHits),
  );
}

function roleSearch(search: string | undefined): SQL | undefined {
  const pattern = likePattern(search);
  if (!pattern) {
    return undefined;
  }
  return or(ilike(role.name, pattern), ilike(role.code, pattern));
}

function pageOf<T>(
  rows: T[],
  active: boolean,
  counts: { activeCount: number; inactiveCount: number },
): DirectoryPage<T> {
  return {
    rows,
    total: active ? counts.activeCount : counts.inactiveCount,
    activeCount: counts.activeCount,
    inactiveCount: counts.inactiveCount,
  };
}

function likePattern(search: string | undefined): string | undefined {
  const trimmed = search?.trim();
  if (!trimmed) {
    return undefined;
  }
  return `%${trimmed.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function assignmentKey(row: {
  level: AssignmentRow['level'];
  branchId: string | null;
  companyId: string | null;
  unitId: string | null;
}): string {
  switch (row.level) {
    case 'branch':
      return `branch:${row.branchId ?? ''}`;
    case 'company':
      return `company:${row.companyId ?? ''}`;
    case 'unit':
      return `unit:${row.unitId ?? ''}`;
    case 'corporate':
      return 'corporate';
    default: {
      const unknown: never = row.level;
      throw new Error(`Unknown assignment level ${JSON.stringify(unknown)}.`);
    }
  }
}

async function insertAssignment(
  tx: AppDatabase,
  userId: string,
  draft: AssignmentDraft,
  stamp: WriteStamp,
): Promise<AssignmentRow> {
  const id = uuidv7();
  await tx.insert(scopeAssignment).values({
    id,
    userId,
    roleId: draft.roleId,
    level: draft.level,
    branchId: draft.branchId,
    companyId: draft.companyId,
    unitId: draft.unitId,
    ...stampInsert(stamp),
  });
  return {
    id,
    level: draft.level,
    branchId: draft.branchId,
    companyId: draft.companyId,
    unitId: draft.unitId,
    roleId: draft.roleId,
  };
}

/** The user whose employee code matches, ignoring case and outer spaces. */
export async function findUserByEmployeeCode(
  tx: AppDatabase,
  employeeCode: string,
): Promise<UserRecord | null> {
  const rows = await tx
    .select()
    .from(appUser)
    .where(eq(appUser.employeeCodeKey, employeeCodeKey(employeeCode)))
    .limit(1);
  const row = rows[0];
  return row ? toUser(row) : null;
}

/** A user's branch access request. */
export interface BranchAccessRequestRecord {
  id: string;
  tenantId: string;
  userId: string;
  branchText: string;
  note: string | null;
  status: 'waiting' | 'declined' | 'approved';
  sentAt: Date;
  answeredAt: Date | null;
  deskNote: string | null;
  branchId: string | null;
  version: number;
}

function toBranchAccessRequest(
  row: typeof branchAccessRequest.$inferSelect,
): BranchAccessRequestRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    branchText: row.branchText,
    note: row.note,
    status: asRequestStatus(row.status),
    sentAt: row.sentAt,
    answeredAt: row.answeredAt,
    deskNote: row.deskNote,
    branchId: row.branchId,
    version: row.version,
  };
}

function asRequestStatus(value: string): BranchAccessRequestRecord['status'] {
  if (value === 'waiting' || value === 'declined' || value === 'approved') {
    return value;
  }
  throw new Error(`Unknown branch access request status ${value}.`);
}

/** The user's newest branch access request, or null when they have sent none. */
export async function findNewestBranchAccessRequest(
  tx: AppDatabase,
  userId: string,
): Promise<BranchAccessRequestRecord | null> {
  const rows = await tx
    .select()
    .from(branchAccessRequest)
    .where(eq(branchAccessRequest.userId, userId))
    .orderBy(desc(branchAccessRequest.sentAt), desc(branchAccessRequest.id))
    .limit(1);
  const row = rows[0];
  return row ? toBranchAccessRequest(row) : null;
}

/**
 * Inserts a waiting request. A second waiting request for the same user breaks the unique index
 * `branch_access_request_waiting_uidx`; the caller maps that to `alreadyWaiting`.
 */
export async function insertBranchAccessRequest(
  tx: AppDatabase,
  input: { userId: string; branchText: string; note: string | null; stamp: WriteStamp },
): Promise<BranchAccessRequestRecord> {
  const rows = await tx
    .insert(branchAccessRequest)
    .values({
      userId: input.userId,
      branchText: input.branchText,
      note: input.note,
      status: 'waiting',
      sentAt: input.stamp.at,
      ...stampInsert(input.stamp),
    })
    .returning();
  const row = rows[0];
  if (!row) {
    throw new Error('The branch access request row was not returned after insert.');
  }
  return toBranchAccessRequest(row);
}

/** The signed-in user's preference row. */
export interface UserPreferenceRecord {
  id: string;
  tenantId: string;
  userId: string;
  preferences: Record<string, unknown>;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export async function findUserPreferences(
  tx: AppDatabase,
  userId: string,
): Promise<UserPreferenceRecord | null> {
  const rows = await tx
    .select()
    .from(userPreference)
    .where(eq(userPreference.userId, userId))
    .limit(1);
  const row = rows[0];
  return row ? toUserPreference(row) : null;
}

/**
 * Ensures the user's preference row exists, locks it, merges `patch` and returns the saved row.
 * Two concurrent PATCHes of different keys take turns on the lock, so neither loses the other.
 */
export async function saveUserPreferencesLocked(
  tx: AppDatabase,
  input: { userId: string; patch: UpdatePreferencesInput; stamp: WriteStamp },
): Promise<UserPreferenceRecord & { changedKeys: readonly string[] }> {
  await tx
    .insert(userPreference)
    .values({
      id: uuidv7(),
      userId: input.userId,
      preferences: {},
      ...stampInsert({ ...input.stamp, version: 1 }),
    })
    .onConflictDoNothing({ target: [userPreference.tenantId, userPreference.userId] });
  const lockedRows = await tx
    .select()
    .from(userPreference)
    .where(eq(userPreference.userId, input.userId))
    .limit(1)
    .for('update');
  const locked = lockedRows[0];
  if (!locked) {
    throw new Error('The user preference row was not visible after insert.');
  }
  const changedKeys = Object.keys(input.patch);
  const cleared = new Set(
    Object.entries(input.patch)
      .filter(([, value]) => value === null)
      .map(([key]) => key),
  );
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(locked.preferences as Record<string, unknown>)) {
    if (!cleared.has(key)) {
      next[key] = value;
    }
  }
  for (const [key, value] of Object.entries(input.patch)) {
    if (value !== null && value !== undefined) {
      next[key] = value;
    }
  }
  const savedRows = await tx
    .update(userPreference)
    .set({
      preferences: next,
      ...stampUpdate({ ...input.stamp, version: locked.version + 1 }),
    })
    .where(eq(userPreference.id, locked.id))
    .returning();
  const saved = savedRows[0];
  if (!saved) {
    throw new Error('The user preference row was not returned after update.');
  }
  return { ...toUserPreference(saved), changedKeys };
}

function toUserPreference(row: typeof userPreference.$inferSelect): UserPreferenceRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    preferences: (row.preferences ?? {}) as Record<string, unknown>,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}
