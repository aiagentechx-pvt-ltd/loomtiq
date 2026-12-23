import { sql, type SQL } from 'drizzle-orm';
import { boolean, check, index, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { pushPlatforms, userKinds } from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema access. Grants stay in the product, not in IAM. */
export const access = moduleSchema('access');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

export const appUser = access.table(
  'app_user',
  {
    id: uuid('id').primaryKey(),
    ...standardColumns(),
    /** The login ID. Unique within the tenant, ignoring case. */
    employeeCode: text('employee_code').notNull(),
    /** The code compared without case. It is what the unique index is on. */
    employeeCodeKey: text('employee_code_key').notNull(),
    /** Contact detail only. It is no longer the login, so it may be empty. */
    email: text('email'),
    displayName: text('display_name').notNull(),
    active: boolean('active').notNull().default(true),
    activeLevel: text('active_level'),
    activeBranchId: uuid('active_branch_id'),
    activeCompanyId: uuid('active_company_id'),
    /** The branch the user starts in. It is checked against their scope when it is set. */
    defaultBranchId: uuid('default_branch_id'),
    /** The most recent successful sign-in. Null until the user first signs in. */
    lastSignInAt: timestamp('last_sign_in_at', { withTimezone: true, mode: 'date' }),
    /** The sign-in before the latest one, for the home page. Null until the second sign-in. */
    previousSignInAt: timestamp('previous_sign_in_at', { withTimezone: true, mode: 'date' }),
    /**
     * The branch a request last worked in. Unlike `activeBranchId` it is kept when the branch is
     * taken away, so the no-branch screen can name it.
     */
    lastBranchId: uuid('last_branch_id'),
    /** The code and name of that branch, kept from when the user could still read it. */
    lastBranchCode: text('last_branch_code'),
    lastBranchName: text('last_branch_name'),
    /** When a request last moved the user into a branch. Settles older branch access requests. */
    lastBranchAt: timestamp('last_branch_at', { withTimezone: true, mode: 'date' }),
    /** Staff, or a supplier user who acts only for one supplier (ADR-0031 D1). */
    userKind: text('user_kind').notNull().default('staff'),
    /** The supplier of a supplier user: `master_data.party.id`, a checked id, not a foreign key. */
    partyId: uuid('party_id'),
  },
  (table) => [
    uniqueIndex('app_user_tenant_id_uidx').on(table.tenantId, table.id),
    uniqueIndex('app_user_tenant_employee_code_key_uidx').on(table.tenantId, table.employeeCodeKey),
    uniqueIndex('app_user_tenant_email_uidx').on(table.tenantId, table.email),
    check('app_user_kind_chk', checkInList(sql`${table.userKind}`, userKinds)),
    check(
      'app_user_party_chk',
      sql`(${table.userKind} = 'supplier') = (${table.partyId} is not null)`,
    ),
    index('app_user_tenant_party_idx')
      .on(table.tenantId, table.partyId)
      .where(sql`${table.partyId} is not null`),
    check(
      'app_user_active_scope',
      sql`(
        (${table.activeLevel} is null and ${table.activeBranchId} is null and ${table.activeCompanyId} is null)
        or (${table.activeLevel} = 'branch' and ${table.activeBranchId} is not null and ${table.activeCompanyId} is null)
        or (${table.activeLevel} = 'company' and ${table.activeCompanyId} is not null)
        or (${table.activeLevel} = 'unit' and ${table.activeCompanyId} is null)
        or (${table.activeLevel} = 'corporate' and ${table.activeCompanyId} is null)
      )`,
    ),
  ],
);

/**
 * One row for every temporary password issued: the first password and each reset.
 * It records the identity check the support desk made and is only ever inserted.
 * The password itself is never stored here; IAM keeps its hash.
 */
export const passwordIssue = access.table(
  'password_issue',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    reason: text('reason').notNull(),
    checkedBy: text('checked_by').notNull(),
    checkMethod: text('check_method').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    index('password_issue_tenant_user_idx').on(table.tenantId, table.userId),
    check('password_issue_reason', sql`${table.reason} in ('first', 'reset')`),
  ],
);

/**
 * A user's own request for branch access, sent from the no-branch screen. It is
 * only ever inserted by the user; the support desk's answer is the only change, and asking again is
 * a new row. `branch_id` has no foreign key because access migrates before org.
 */
export const branchAccessRequest = access.table(
  'branch_access_request',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    branchText: text('branch_text').notNull(),
    note: text('note'),
    status: text('status').notNull().default('waiting'),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }).notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true, mode: 'date' }),
    deskNote: text('desk_note'),
    /** The branch the desk assigned. Set only when approved. */
    branchId: uuid('branch_id'),
  },
  (table) => [
    index('branch_access_request_tenant_user_idx').on(table.tenantId, table.userId, table.sentAt),
    // One request waits at a time, also when two are sent at once.
    uniqueIndex('branch_access_request_waiting_uidx')
      .on(table.tenantId, table.userId)
      .where(sql`${table.status} = 'waiting'`),
    check(
      'branch_access_request_status',
      sql`${table.status} in ('waiting', 'declined', 'approved')`,
    ),
    check(
      'branch_access_request_answer',
      sql`(${table.status} = 'waiting') = (${table.answeredAt} is null)
        and (${table.status} = 'approved') = (${table.branchId} is not null)`,
    ),
  ],
);

export const role = access.table(
  'role',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [uniqueIndex('role_tenant_code_uidx').on(table.tenantId, table.code)],
);

export const rolePermission = access.table(
  'role_permission',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    permissionKey: text('permission_key').notNull(),
  },
  (table) => [
    uniqueIndex('role_permission_grant_uidx').on(table.tenantId, table.roleId, table.permissionKey),
  ],
);

export const scopeAssignment = access.table(
  'scope_assignment',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    level: text('level').notNull(),
    branchId: uuid('branch_id'),
    companyId: uuid('company_id'),
    /**
     * An org division, region zone, region or zone (`org.unit`). No foreign key: the runner
     * migrates `access` before `org`. The assignment resolves to the branches under the unit today.
     */
    unitId: uuid('unit_id'),
  },
  (table) => [
    uniqueIndex('scope_assignment_unit_uidx')
      .on(table.tenantId, table.userId, table.unitId)
      .where(sql`${table.level} = 'unit'`),
    uniqueIndex('scope_assignment_branch_uidx')
      .on(table.tenantId, table.userId, table.branchId)
      .where(sql`${table.level} = 'branch'`),
    uniqueIndex('scope_assignment_company_uidx')
      .on(table.tenantId, table.userId, table.companyId)
      .where(sql`${table.level} = 'company'`),
    uniqueIndex('scope_assignment_corporate_uidx')
      .on(table.tenantId, table.userId)
      .where(sql`${table.level} = 'corporate'`),
    check(
      'scope_assignment_level',
      sql`(
        (${table.level} = 'branch' and ${table.branchId} is not null and ${table.companyId} is null and ${table.unitId} is null)
        or (${table.level} = 'company' and ${table.companyId} is not null and ${table.branchId} is null and ${table.unitId} is null)
        or (${table.level} = 'unit' and ${table.unitId} is not null and ${table.branchId} is null and ${table.companyId} is null)
        or (${table.level} = 'corporate' and ${table.branchId} is null and ${table.companyId} is null and ${table.unitId} is null)
      )`,
    ),
  ],
);

export const browserSession = access.table(
  'browser_session',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    refreshTokenSeal: text('refresh_token_seal').notNull(),
    idTokenSeal: text('id_token_seal').notNull(),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The application client the session signed in through. One live session per channel and user. */
    channel: text('channel').notNull().default('web'),
    /** Signed in with "Keep me logged in": idle time locks the session instead of ending it. */
    keepSignedIn: boolean('keep_signed_in').notNull().default(false),
    /** The last heartbeat, or the sign-in. Idle time is counted from here. */
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    /** Set when idle time locked the session. Only a password unlocks it. */
    lockedAt: timestamp('locked_at', { withTimezone: true, mode: 'date' }),
    /** Set when the session ended but its row is kept, so the next call can say why. The sealed refresh token stays until IAM has ended it. */
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'date' }),
    endedReason: text('ended_reason'),
  },
  (table) => [
    index('browser_session_tenant_user_idx').on(table.tenantId, table.userId),
    check(
      'browser_session_ended_reason',
      sql`(${table.endedAt} is null) = (${table.endedReason} is null)
        and (${table.endedReason} is null or ${table.endedReason} in ('replaced', 'idle', 'absolute', 'signed-out', 'refresh-failed'))`,
    ),
  ],
);

/**
 * The signed-in user's own shell preferences. One row per user: My Home,
 * Quick access, pinned modules and the start page. Layouts stay out until ADR-0015.
 */
export const userPreference = access.table(
  'user_preference',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    /** Partial `UserPreferences` object. Unknown or invalid keys are dropped on read. */
    preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    uniqueIndex('user_preference_tenant_user_uidx').on(table.tenantId, table.userId),
  ],
);

/**
 * The push token of the device a person uses in the field app. One row per install of the app: a
 * sign-in on the same device by another person moves the row to them. A token is not a master or a
 * posted document, so signing out deletes the row.
 */
export const pushDevice = access.table(
  'push_device',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    /** Made once per install by the app. It is the key a token is replaced by. */
    deviceInstallId: uuid('device_install_id').notNull(),
    platform: text('platform').notNull(),
    token: text('token').notNull(),
    appVersion: text('app_version').notNull(),
  },
  (table) => [
    uniqueIndex('push_device_tenant_install_uidx').on(table.tenantId, table.deviceInstallId),
    index('push_device_tenant_user_idx').on(table.tenantId, table.userId),
    check('push_device_platform_chk', checkInList(sql`${table.platform}`, pushPlatforms)),
  ],
);
