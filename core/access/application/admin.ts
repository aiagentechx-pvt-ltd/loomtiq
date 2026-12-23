import type { AuditActor, AuditField, AuditValue } from '@loomtiq/audit';
import {
  assertPermission,
  isUuid,
  AuthError,
  AuthErrorCode,
  permissionKey,
  type PermissionCatalogue,
  type PermissionGroup,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { ResolvedScope, ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeCommand,
  executeWrite,
  fieldsFromIssues,
  stripClientScope,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type VersionedRecord,
  type WriteCaller,
  type WriteCommand,
  type WriteStamp,
} from '@loomtiq/write';
import {
  employeeAccessState,
  listAccessRequestViews,
  findEmployeeSummariesByCodes,
  findEmployeeSummaryByCode,
  type EmployeeSummary,
} from '@loomtiq/workforce';
import {
  createRoleSchema,
  accessRequestListQuerySchema,
  createUserSchema,
  resetPasswordSchema,
  roleActiveSchema,
  roleListQuerySchema,
  updateRoleSchema,
  updateUserSchema,
  userActiveSchema,
  userListQuerySchema,
  type AccessRequestItem,
  type AssignmentInput,
  type CreateRoleInput,
  type CreateUserInput,
  type IdentityCheckInput,
  type RoleActiveInput,
  type RoleData,
  type RolePeopleData,
  type TemporaryPasswordIssue,
  type UpdateRoleInput,
  type UpdateUserInput,
  setDefaultBranchSchema,
  type UserActiveInput,
  type UserClass,
  type UserKind,
  type UserData,
} from '@loomtiq/contracts';
import { z } from 'zod';
import {
  rolesEdit,
  rolesSave,
  rolesView,
  userExitEdit,
  usersEdit,
  usersSave,
  usersView,
} from '../domain/permissions';
import type { BusinessToday } from './business-date';
import { IdentityDirectoryError, type FloorDirectory, type IdentityDirectory } from './identity';
import { assertSeatFree, takeSeat } from './seats';
import { scopeBranchIds } from './scope-branches';
import type { SupplierDirectory, SupplierPortal } from './suppliers';
import type { UnitDirectory } from './units';
import { lockTenantManagerChanges } from './manager-lock.sql-escape';
import { withAccessTransaction } from '../infra/transaction';
import {
  countActiveGrantHolders,
  countRoleUsers,
  deleteBrowserSessions,
  employeeCodeTaken,
  findRole,
  findRoles,
  findUser,
  findUserByEmployeeCode,
  findUserNames,
  insertAdminUser,
  insertPasswordIssue,
  insertRoleRecord,
  listAssignmentViews,
  listGrants,
  listRolePeople,
  listRoles,
  listUsers as listUserRows,
  replaceAssignments,
  replaceGrants,
  saveRoleActiveIfVersion,
  saveRoleNameIfVersion,
  saveDefaultBranchIfVersion,
  saveUserActiveIfVersion,
  saveUserProfileIfVersion,
  type AssignmentChange,
  type AssignmentDraft,
  type AssignmentView,
  type GrantChange,
  type GrantRow,
  type PasswordIssueRecord,
  type RoleRecord,
  type UserRecord,
} from '../infra/repository';

const SAVE_USERS = permissionKey(usersSave);
const EDIT_USERS = permissionKey(usersEdit);
/** What the tenant must always keep one active user able to do: create users and change them. */
const MANAGE_USERS = [SAVE_USERS, EDIT_USERS] as const;
const LOCKOUT = 'The tenant must keep an active user who can keep managing users.';

/** One catalogue entry as the role matrix reads it. */
export interface PermissionChoiceData {
  key: string;
  module: string;
  menu: string;
  action: string;
  label: string;
  group: PermissionGroup;
  moduleLabel: string;
  menuLabel: string;
}

/**
 * Called inside the transaction that deactivates a user, on the administrator's
 * path and on the employee-exit path alike. Whatever it writes commits or rolls
 * back with the deactivation. Seat release plugs in here. The default does nothing.
 */
export type UserDeactivatedHook = (tx: AppDatabase, userId: string) => Promise<void>;

export const noUserDeactivatedHook: UserDeactivatedHook = () => Promise.resolve();

export interface AdminDeps {
  readonly db: AppDatabase;
  /** The product the tenant's plan and seats are kept under. The host names it. */
  readonly productKey: string;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly identity: IdentityDirectory;
  /** Checks the unit of a regional assignment. Without it, such an assignment is refused. */
  readonly units?: UnitDirectory;
  /** Where a problem an operator must act on is written. */
  readonly report?: (message: string) => void;
  readonly onUserDeactivated?: UserDeactivatedHook;
  /** Today's business date for the caller (rule 4). A seat is judged against the plan's dates on it. */
  readonly businessToday: BusinessToday;
  /**
   * Marks a Workforce access request fulfilled, as a system caller the api host builds. It is safe to
   * repeat. Without it a request cannot be fulfilled.
   */
  readonly markAccessRequestFulfilled?: AccessRequestMarker;
  /** Finds the supplier of an invitation. Without it no supplier can be invited. */
  readonly suppliers?: SupplierDirectory;
  /** The key list a supplier role may hold, from the host. Without it a supplier role may hold none. */
  readonly supplierPortal?: SupplierPortal;
  /** Floor devices, badges and PINs at IAM. Without it every device route is refused (fail closed). */
  readonly floor?: FloorDirectory;
}

/** Closes a Workforce access request after its user exists. Idempotent: a request already fulfilled is success. */
export type AccessRequestMarker = (tenantId: string, requestId: string) => Promise<void>;

export interface AdminPrincipal {
  /** The signed-in user employee code. It labels the audit entry. */
  readonly loginId: string;
  readonly permissions: ReadonlySet<string>;
  readonly auth: VerifiedAuthContext | null;
  readonly scope: ResolvedScope | null;
  /** The branch the caller works in, for the business date. Null judges by the earliest across branches. */
  readonly activeBranchId?: string | null;
}

export interface ReadyPrincipal extends AdminPrincipal {
  readonly auth: VerifiedAuthContext;
  readonly scope: ResolvedScope;
}

export interface UserAdminRecord extends UserRecord {
  assignments: AssignmentView[];
  /** The Workforce employee with this user's code, read on the same transaction. */
  employee: EmployeeSummary | null;
  assignmentChanges: AssignmentChange;
  /** Set on the write that issued a temporary password. */
  passwordIssue?: PasswordIssueRecord;
}

interface RoleAdminRecord extends VersionedRecord {
  tenantId: string;
  code: string;
  name: string;
  active: boolean;
  permissionKeys: string[];
  grantChanges: GrantChange;
}

export async function createUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ data: unknown; issued: TemporaryPasswordIssue }> {
  guard(deps, principal, SAVE_USERS);
  const parsed = createUserSchema.safeParse(stripClientScope(body));
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  return provisionUser(deps, principal, { parsed: parsed.data, body, defaultBranchId: null });
}

/** What making a user needs beyond the form: where they start, and checks only one entry path makes. */
export interface ProvisionInput {
  readonly parsed: CreateUserInput;
  /** The body `executeWrite` validates again. */
  readonly body: unknown;
  readonly defaultBranchId: string | null;
  /** Reads that must pass before a login is made, and again inside the write. */
  readonly check?: (tx: AppDatabase) => Promise<void>;
}

/**
 * Makes a user, one entry path for the Users screen and for a Workforce access request:
 *
 * 1. Reads: roles, units, a free employee code, the path's own checks, and a seat. A refused plan
 *    stops here, before IAM holds anything.
 * 2. IAM makes the login and its temporary password (identity check required). The seat
 *    subject is the IAM user id, which is also the `app_user` id, so the seat cannot come first.
 * 3. One audited write: the same checks again, the seat (under the plan row's lock, so two
 *    administrators cannot share the last one), the user, its assignments, and the password issue.
 *
 * If step 3 fails for any reason the new login is removed, so nothing remains: no user, no seat.
 */
export async function provisionUser(
  deps: AdminDeps,
  principal: ReadyPrincipal,
  input: ProvisionInput,
): Promise<{ data: unknown; issued: TemporaryPasswordIssue }> {
  const { parsed } = input;
  const today = await todayFor(deps, principal);
  await read(deps, principal, async (tx) => {
    await assertKnownRoles(
      tx,
      parsed.assignments.map((row) => row.roleId),
    );
    await assertAssignableUnits(deps.units, tx, normalizeAssignments(parsed.assignments));
    // IAM refuses a code it already has, but only after a login exists. Check here first.
    if (await employeeCodeTaken(tx, parsed.employeeCode)) {
      throw fieldError('employeeCode', 'This employee code is already in use.');
    }
    await input.check?.(tx);
    await assertSeatFree(tx, deps.productKey, today);
  });
  let login: { userId: string; temporaryPassword: string; expiresAt: Date };
  try {
    login = await deps.identity.createLogin({
      organizationId: principal.auth.tenantId,
      loginId: parsed.employeeCode,
      name: parsed.displayName,
      identityCheck: toIdentityCheck(parsed.identityCheck),
    });
  } catch (error) {
    throw mapIdentity(error);
  }
  try {
    const written = await executeWrite(
      caller(deps, principal),
      createUserCommand(login.userId, deps.units, {
        productKey: deps.productKey,
        today,
        defaultBranchId: input.defaultBranchId,
        ...(input.check ? { check: input.check } : {}),
      }),
      input.body,
    );
    return { data: written.data, issued: toIssue(login) };
  } catch (error) {
    // A login without its user row would block the employee code. It is new and unused, so remove it.
    try {
      await deps.identity.discardLogin(login.userId);
    } catch (discardError) {
      const message = `The user could not be saved, and its new login could not be removed. Login ${login.userId} for employee code ${parsed.employeeCode} must be removed from IAM before the code can be used again.`;
      deps.report?.(`${message} Removal failed: ${errorText(discardError)}`);
      throw new Error(message, { cause: error });
    }
    throw error;
  }
}

/**
 * Gives a user who already exists a seat, on the caller's audited transaction. A replay of a
 * fulfilled request goes through here, so a plan that has filled since refuses it (ENT-001)
 * instead of letting a user stand outside the count. A user who holds one keeps it.
 */
export async function ensureSeat(
  deps: AdminDeps,
  principal: ReadyPrincipal,
  userId: string,
): Promise<void> {
  const today = await todayFor(deps, principal);
  await withAccessTransaction(
    deps.db,
    { tenantId: principal.auth.tenantId, userId: principal.auth.userId },
    deps.resolver,
    (tx) => takeSeat(tx, { productKey: deps.productKey, userId, today }),
    {
      assignment: principal.auth.assignment,
      actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    },
  );
}

/** Today's business date for the caller, read before a write because it reads on its own. */
export function todayFor(deps: AdminDeps, principal: ReadyPrincipal): Promise<string> {
  return deps.businessToday(
    { db: deps.db, auth: principal.auth, resolver: deps.resolver },
    principal.activeBranchId ?? null,
  );
}

/**
 * The reset. The receipt and the audit row are written first: a reset the log does not show must
 * never exist, and an audit row without a password (IAM failed) only over-reports. Only the call
 * that wrote the receipt asks IAM, so a repeat of the same command makes no second password. It
 * answers `issued: null`, because a password is shown once and never stored.
 */
export async function resetUserPassword(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown; issued: TemporaryPasswordIssue | null }> {
  guard(deps, principal, EDIT_USERS);
  const parsed = resetPasswordSchema.safeParse(stripClientScope(body));
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  let recorded = false;
  const written = await executeCommand(
    caller(deps, principal),
    resetPasswordCommand(() => {
      recorded = true;
    }),
    { ...parsed.data, personId: id },
  );
  if (!recorded) {
    return { ['data']: written.data, issued: null };
  }
  try {
    const issued = await deps.identity.issueTemporaryPassword({
      userId: id,
      identityCheck: toIdentityCheck(parsed.data.identityCheck),
    });
    return { data: written.data, issued: toIssue(issued) };
  } catch (error) {
    throw mapIdentity(error);
  }
}

export async function updateUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_USERS);
  const parsed = updateUserSchema.safeParse(stripClientScope(body));
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  await read(deps, principal, async (tx) => {
    const existing = await findUser(tx, id);
    if (!existing) {
      throw notFound();
    }
    await assertKnownRoles(
      tx,
      parsed.data.assignments.map((row) => row.roleId),
    );
    await assertAssignableUnits(
      deps.units,
      tx,
      normalizeAssignments(parsed.data.assignments),
      await listAssignmentViews(tx, [id]),
    );
  });
  const today = await todayFor(deps, principal);
  const result = await executeWrite(
    caller(deps, principal),
    updateUserCommand(id, deps, today),
    body,
  );
  try {
    await deps.identity.updateLogin({ userId: id, name: parsed.data.displayName });
  } catch (error) {
    throw mapIdentity(error);
  }
  return result;
}

export async function deactivateUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_USERS);
  return executeWrite(caller(deps, principal), deactivateUserCommand(deps, id), body);
}

/** Who blocks the ERP user of an employee who has left. A system caller, never a request. */
export interface ExitBlockDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly identity: IdentityDirectory;
  readonly auth: VerifiedAuthContext;
  readonly granted: ReadonlySet<string>;
  /** Describes regional (unit) assignments in the result. Optional, as for the admin deps. */
  readonly units?: UnitDirectory;
  readonly actor: AuditActor;
  readonly onUserDeactivated?: UserDeactivatedHook;
  /** Where a problem an operator must act on is written. */
  readonly report?: (message: string) => void;
}

export interface ExitBlockInput {
  /** The employee code of the person who left. */
  readonly employeeCode: string;
  /** The Workforce status that caused the block. */
  readonly workforceStatus: 'inactive';
  /** The employment event the block answers. It labels the audit row. */
  readonly eventId: string;
}

export type ExitBlockResult =
  /** No ERP user. `iamUserId` is the IAM login that was disabled, if the employee had one. */
  | { readonly outcome: 'no-user'; readonly iamUserId: string | null }
  | { readonly outcome: 'blocked' | 'already-inactive'; readonly userId: string };

/**
 * Block the ERP user whose employee code is this employee's: deactivate the
 * user, delete the browser sessions, write the "Employee exit restriction"
 * audit row, then disable the IAM login (which also revokes its sessions). It
 * is safe to run again: a user who is already inactive gets the audit row and
 * the IAM disable, so a failed disable is finished by the retry. An employee
 * with no ERP user may still have an IAM login (made, never used): it is found
 * by organisation and employee code and disabled. The write does not apply the
 * last-administrator rule. A person who has left cannot sign in whatever it
 * says, and refusing the exit would only leave their IAM login live. When the
 * exit leaves no active user who can manage users, `report` says so.
 */
export async function blockExitedUser(
  deps: ExitBlockDeps,
  input: ExitBlockInput,
): Promise<ExitBlockResult> {
  const found = await withAccessTransaction(
    deps.db,
    { tenantId: deps.auth.tenantId, userId: deps.auth.userId },
    deps.resolver,
    (tx) => findUserByEmployeeCode(tx, input.employeeCode),
    { assignment: deps.auth.assignment },
  );
  // A supplier login may equal an employee code: the exit must not touch it (ADR-0031 Q16).
  if (found?.userKind === 'supplier') {
    return { outcome: 'no-user', iamUserId: null };
  }
  if (!found) {
    const iamUserId = await deps.identity.findLoginUserId({
      organizationId: deps.auth.tenantId,
      loginId: input.employeeCode,
    });
    if (iamUserId !== null) {
      await deps.identity.disableLogin(iamUserId);
    }
    return { outcome: 'no-user', iamUserId };
  }
  const scope = await deps.resolver.resolve(deps.auth);
  const written = await executeWrite(
    {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      auth: deps.auth,
      granted: deps.granted,
      scope,
      actor: deps.actor,
    },
    exitBlockCommand(deps, found.id, input),
    { version: found.version },
  );
  await deps.identity.disableLogin(found.id);
  if (found.active && (written.data as ExitBlockData).managersLeft === 0) {
    deps.report?.(
      `After employee ${found.employeeCode} left, tenant ${deps.auth.tenantId} has no active corporate user ` +
        'who holds both access.users.save and access.users.edit. Nobody there can manage users: ' +
        'the support desk must give that right to an active employee.',
    );
  }
  return { outcome: found.active ? 'blocked' : 'already-inactive', userId: found.id };
}

export async function setDefaultBranch(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_USERS);
  // `branchId` is a client scope key, which the write pipeline strips from every body. Here it is
  // the value being set, not a scope, so it is read first and the pipeline sees only the version.
  const parsed = setDefaultBranchSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  return executeWrite(
    caller(deps, principal),
    defaultBranchCommand(deps, id, parsed.data.branchId),
    { version: parsed.data.version },
  );
}

/**
 * Workforce's requests for ERP access, for the Users screen to work through. They are read from Workforce under
 * the caller's own branch scope, so a request for an employee outside it is not listed. Who asked
 * is shown by name when the asker is a user of this tenant.
 */
export async function listAccessRequests(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: AccessRequestItem[] }> {
  guard(deps, principal, permissionKey(usersView));
  const parsed = accessRequestListQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const requests = await listAccessRequestViews(
    { db: deps.db, auth: principal.auth, resolver: deps.resolver },
    { status: parsed.data.status },
  );
  const names = await read(deps, principal, (tx) =>
    findUserNames(tx, requests.map((request) => request.requestedBy).filter(isUuid)),
  );
  return {
    data: requests.map((request) => ({
      id: request.id,
      status: request.state,
      employee: {
        code: request.employee.code,
        name: request.employee.name,
        designation: request.employee.designation,
        companyId: request.employee.companyId,
        homeBranchId: request.employee.homeBranchId,
        status: request.employee.status,
      },
      note: request.note,
      requestedBy: names.get(request.requestedBy) ?? request.requestedBy,
      requestedAt: request.requestedAt,
    })),
  };
}

export async function reactivateUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_USERS);
  const today = await todayFor(deps, principal);
  return executeWrite(caller(deps, principal), reactivateUserCommand(deps, id, today), body);
}

export function listUserDirectory(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: CountedPage<UserData> }> {
  return listDirectory(
    deps,
    principal,
    permissionKey(usersView),
    (value) => userListQuerySchema.safeParse(value),
    query,
    async (tx, filter) => {
      const page = await listUserRows(tx, filter);
      const views = await withUnits(
        tx,
        deps.units,
        await listAssignmentViews(
          tx,
          page.rows.map((row) => row.id),
        ),
      );
      const employees = await findEmployeeSummariesByCodes(
        tx,
        page.rows.map((row) => row.employeeCode),
      );
      return {
        rows: page.rows.map((row) =>
          toUserData(row, views, employees.get(row.employeeCode.toLowerCase()) ?? null),
        ),
        total: page.total,
        activeCount: page.activeCount,
        inactiveCount: page.inactiveCount,
      };
    },
  );
}

export async function getUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
): Promise<{ data: UserData }> {
  guard(deps, principal, permissionKey(usersView));
  return read(deps, principal, async (tx) => {
    const loaded = await loadUser(tx, id, deps.units);
    if (!loaded) {
      throw notFound();
    }
    return { data: toUserData(loaded, loaded.assignments, loaded.employee) };
  });
}

export async function createRole(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, permissionKey(rolesSave));
  return executeWrite(caller(deps, principal), createRoleCommand(deps.catalogue), body);
}

export async function updateRole(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, permissionKey(rolesEdit));
  return executeWrite(caller(deps, principal), updateRoleCommand(deps, id), body);
}

export async function deactivateRole(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, permissionKey(rolesEdit));
  return executeWrite(caller(deps, principal), deactivateRoleCommand(id), body);
}

export async function reactivateRole(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, permissionKey(rolesEdit));
  return executeWrite(caller(deps, principal), reactivateRoleCommand(id), body);
}

export function listRoleDirectory(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: CountedPage<RoleData> }> {
  return listDirectory(
    deps,
    principal,
    permissionKey(rolesView),
    (value) => roleListQuerySchema.safeParse(value),
    query,
    async (tx, filter) => {
      const page = await listRoles(tx, filter);
      const ids = page.rows.map((row) => row.id);
      const grants = await listGrants(tx, ids);
      const counts = await countRoleUsers(tx, ids);
      return {
        rows: page.rows.map((row) =>
          toRoleData(row, keysFor(grants, row.id), counts.get(row.id) ?? 0),
        ),
        total: page.total,
        activeCount: page.activeCount,
        inactiveCount: page.inactiveCount,
      };
    },
  );
}

export async function getRole(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
): Promise<{ data: RoleData }> {
  guard(deps, principal, permissionKey(rolesView));
  return read(deps, principal, async (tx) => {
    const loaded = await loadRole(tx, id);
    if (!loaded) {
      throw notFound();
    }
    const counts = await countRoleUsers(tx, [loaded.id]);
    return { data: toRoleData(loaded, loaded.permissionKeys, counts.get(loaded.id) ?? 0) };
  });
}

/** How many people hold the role, and the first few by name. A role change reaches all of them. */
const PEOPLE_PREVIEW = 5;

export async function listRoleHolders(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
): Promise<{ data: RolePeopleData }> {
  // Names and employee codes are user data, so seeing them needs the users screen as well as the roles screen.
  guard(deps, principal, permissionKey(rolesView));
  guard(deps, principal, permissionKey(usersView));
  return read(deps, principal, async (tx) => {
    const found = await findRole(tx, id);
    if (!found) {
      throw notFound();
    }
    return { data: await listRolePeople(tx, found.id, PEOPLE_PREVIEW) };
  });
}

export function listPermissionCatalogue(
  deps: AdminDeps,
  principal: AdminPrincipal,
): { data: PermissionChoiceData[] } {
  guard(deps, principal, permissionKey(rolesView));
  return {
    data: deps.catalogue.grantable().map((item) => ({
      key: permissionKey(item),
      module: item.module,
      menu: item.menu,
      action: item.action,
      label: item.label,
      group: item.group,
      moduleLabel: item.moduleLabel,
      menuLabel: item.menuLabel,
    })),
  };
}

function createUserCommand(
  userId: string,
  units: UnitDirectory | undefined,
  options: {
    productKey: string;
    today: string;
    defaultBranchId: string | null;
    check?: (tx: AppDatabase) => Promise<void>;
  },
): WriteCommand<CreateUserInput, UserAdminRecord> {
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: SAVE_USERS },
    schema: createUserSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const drafts = normalizeAssignments(session.input.assignments);
      await assertKnownRoles(
        session.tx,
        drafts.map((row) => row.roleId),
      );
      await assertAssignableUnits(units, session.tx, drafts);
      await options.check?.(session.tx);
      return insertNewUser(session.tx, session.stamp, {
        ...options,
        ...session.input,
        userId,
        units,
        drafts,
      });
    },
    auditedRows: (_session, record) => userAuditRows(null, record, 'insert'),
    toData: (record) => toUserData(record, record.assignments, record.employee),
    uniqueField: { field: 'email', message: 'Email is already in use.' },
  };
}

/**
 * The rows of a new user: the user, its seat, its assignments and its first password issue. A staff
 * user by default; a supplier user also carries its kind and party (ADR-0031 D1).
 */
export async function insertNewUser(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: Pick<CreateUserInput, 'employeeCode' | 'email' | 'displayName' | 'identityCheck'> & {
    userId: string;
    units: UnitDirectory | undefined;
    productKey: string;
    today: string;
    defaultBranchId: string | null;
    drafts: readonly AssignmentDraft[];
    userKind?: UserKind;
    partyId?: string | null;
  },
): Promise<UserAdminRecord> {
  const user = await insertAdminUser(tx, {
    id: input.userId,
    employeeCode: input.employeeCode,
    email: input.email,
    displayName: input.displayName,
    defaultBranchId: input.defaultBranchId,
    userKind: input.userKind ?? 'staff',
    partyId: input.partyId ?? null,
    stamp,
  });
  await takeSeat(tx, { productKey: input.productKey, userId: user.id, today: input.today });
  const assignmentChanges = await replaceAssignments(tx, user.id, input.drafts, stamp);
  const assignments = await assignmentsFor(tx, user.id, input.units);
  const passwordIssue = await insertPasswordIssue(tx, {
    userId: user.id,
    reason: 'first',
    ...identityCheckColumns(input.identityCheck),
    stamp,
  });
  return {
    ...user,
    assignments,
    assignmentChanges,
    passwordIssue,
    employee: await employeeOf(tx, user.employeeCode),
  };
}

/**
 * The body as the write pipeline sees it, so the receipt covers the person in the path. `userId` is
 * a client scope key that the pipeline strips from every body, so the person travels as `personId`.
 */
const resetCommandSchema = resetPasswordSchema.extend({ personId: z.string() });
type ResetCommandBody = z.infer<typeof resetCommandSchema>;

/** What the receipt keeps of a reset: who, and how they were checked, never the password. */
const resetReceiptSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  reason: z.literal('reset'),
  checkedBy: z.string(),
  checkMethod: z.string(),
  checkedAt: z.iso.datetime(),
});
type ResetReceipt = z.infer<typeof resetReceiptSchema>;

/** `onRecorded` runs after this call's own transaction commits, never for a repeat. */
function resetPasswordCommand(
  onRecorded: () => void,
): CommandDefinition<ResetCommandBody, ResetReceipt> {
  return {
    module: 'access',
    name: 'reset-password',
    permission: { kind: 'catalogue', key: EDIT_USERS },
    schema: resetCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: resetReceiptSchema,
    handle: async ({ tx, input, stamp, afterCommit }) => {
      const user = await findUser(tx, input.personId);
      if (!user) {
        throw notFound();
      }
      if (!user.active) {
        throw fieldError('user', 'Reactivate the user before issuing a password.');
      }
      const record = await insertPasswordIssue(tx, {
        userId: user.id,
        reason: 'reset',
        ...identityCheckColumns(input.identityCheck),
        stamp,
      });
      afterCommit?.(() => {
        onRecorded();
        return Promise.resolve();
      });
      return {
        result: {
          id: record.id,
          userId: record.userId,
          reason: 'reset',
          checkedBy: record.checkedBy,
          checkMethod: record.checkMethod,
          checkedAt: record.checkedAt.toISOString(),
        },
        auditedRows: [passwordIssueAudit(record)],
      };
    },
  };
}

function updateUserCommand(
  id: string,
  deps: AdminDeps,
  today: string,
): WriteCommand<UpdateUserInput, UserAdminRecord> {
  const units = deps.units;
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: EDIT_USERS },
    schema: updateUserSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      await lockManagerChanges(tx);
      return loadUser(tx, id, units);
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const drafts = normalizeAssignments(session.input.assignments);
      await assertKnownRoles(
        session.tx,
        drafts.map((row) => row.roleId),
      );
      await assertAssignableUnits(units, session.tx, drafts, session.existing.assignments);
      const saved = await saveUserProfileIfVersion(
        session.tx,
        session.existing,
        { email: session.input.email, displayName: session.input.displayName },
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      // An active user holds a seat. A user made before seats existed takes one on their first edit.
      if (saved.active) {
        await takeSeat(session.tx, { productKey: deps.productKey, userId: saved.id, today });
      }
      const assignmentChanges = await replaceAssignments(
        session.tx,
        saved.id,
        drafts,
        session.stamp,
      );
      if (assignmentChanges.inserted.length > 0 || assignmentChanges.deleted.length > 0) {
        await assertManagerRemains(session.tx, 'assignments');
      }
      return {
        ...saved,
        assignments: await assignmentsFor(session.tx, saved.id, units),
        assignmentChanges,
        employee: session.existing.employee,
      };
    },
    auditedRows: (session, record) => userAuditRows(session.existing, record, 'update'),
    toData: (record) => toUserData(record, record.assignments, record.employee),
    uniqueField: { field: 'email', message: 'Email is already in use.' },
  };
}

function deactivateUserCommand(
  deps: AdminDeps,
  id: string,
): WriteCommand<UserActiveInput, UserAdminRecord> {
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: EDIT_USERS },
    schema: userActiveSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      await lockManagerChanges(tx);
      return loadUser(tx, id, deps.units);
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      if (session.existing.id === session.auth.userId) {
        throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
          fields: [{ field: 'active', message: 'You cannot deactivate your own user.' }],
        });
      }
      const saved = await saveUserActiveIfVersion(
        session.tx,
        session.existing,
        false,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      await deleteBrowserSessions(session.tx, saved.id);
      await assertManagerRemains(session.tx, 'active');
      await (deps.onUserDeactivated ?? noUserDeactivatedHook)(session.tx, saved.id);
      await deps.identity.revokeSessions(saved.id);
      return {
        ...saved,
        assignments: await assignmentsFor(session.tx, saved.id, deps.units),
        assignmentChanges: { inserted: [], deleted: [] },
        employee: session.existing.employee,
      };
    },
    auditedRows: (session, record) => userAuditRows(session.existing, record, 'update'),
    toData: (record) => toUserData(record, record.assignments, record.employee),
  };
}

/** `managersLeft` is counted only when this write deactivated the user. */
type ExitBlockRecord = UserAdminRecord & { readonly managersLeft: number | null };

interface ExitBlockData {
  readonly managersLeft: number | null;
}

function exitBlockCommand(
  deps: Pick<ExitBlockDeps, 'onUserDeactivated' | 'units'>,
  id: string,
  input: ExitBlockInput,
): WriteCommand<UserActiveInput, ExitBlockRecord> {
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: permissionKey(userExitEdit) },
    schema: userActiveSchema,
    expectedVersion: (body) => body.version,
    load: async (tx) => {
      const user = await loadUser(tx, id, deps.units);
      return user ? { ...user, managersLeft: null } : null;
    },
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      if (!existing.active) {
        // Already inactive: nothing about the user changes, and its hook already ran.
        // The restriction row is still written, so the exit is on record.
        await deleteBrowserSessions(session.tx, existing.id);
        return existing;
      }
      const saved = await saveUserActiveIfVersion(session.tx, existing, false, session.stamp);
      if (!saved) {
        return 'conflict';
      }
      await deleteBrowserSessions(session.tx, saved.id);
      await (deps.onUserDeactivated ?? noUserDeactivatedHook)(session.tx, saved.id);
      return {
        ...saved,
        assignments: await assignmentsFor(session.tx, saved.id, deps.units),
        assignmentChanges: { inserted: [], deleted: [] },
        employee: existing.employee,
        managersLeft: await countActiveGrantHolders(session.tx, MANAGE_USERS),
      };
    },
    auditedRows: (session, record) => [
      ...(session.existing?.active ? userAuditRows(session.existing, record, 'update') : []),
      {
        entity: 'employee_exit_restriction',
        entityId: input.eventId,
        action: 'insert',
        branchId: null,
        fields: [
          valueField('employee_code', undefined, record.employeeCode, true),
          valueField('hr_status', undefined, input.workforceStatus, true),
          valueField('blocked_at', undefined, session.stamp.at.toISOString(), true),
        ],
      },
    ],
    toData: (record): ExitBlockData => ({ managersLeft: record.managersLeft }),
  };
}

/**
 * Reactivation also enables the IAM login an employee exit disabled. It is refused
 * while Workforce does not show the employee as active, because the session check would
 * refuse the user anyway. A tenant with no employee master is allowed, as it is at
 * sign-in. A supplier user skips the Workforce check (ADR-0031). The IAM call is last, so a
 * failure rolls the reactivation back.
 */
function reactivateUserCommand(
  deps: AdminDeps,
  id: string,
  today: string,
): WriteCommand<UserActiveInput, UserAdminRecord> {
  const units = deps.units;
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: EDIT_USERS },
    schema: userActiveSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadUser(tx, id, units),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      // A supplier user has no Workforce record: its supplier is checked at every request instead.
      if (session.existing.userKind !== 'supplier') {
        const workforce = await employeeAccessState(session.tx, session.existing.employeeCode);
        if (workforce !== 'active' && workforce !== 'no-master') {
          throw fieldError(
            'employee',
            'Make the employee active in Workforce before reactivating the user.',
          );
        }
      }
      // Coming back into service is a new grant of access, so every unit is checked as on create.
      await assertAssignableUnits(units, session.tx, session.existing.assignments);
      const saved = await saveUserActiveIfVersion(
        session.tx,
        session.existing,
        true,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      const restored = {
        ...saved,
        assignments: await assignmentsFor(session.tx, saved.id, units),
        assignmentChanges: { inserted: [], deleted: [] },
        employee: session.existing.employee,
      };
      // Coming back needs a seat again. It is taken before IAM so a full plan changes nothing there.
      await takeSeat(session.tx, { productKey: deps.productKey, userId: saved.id, today });
      await deps.identity.enableLogin(saved.id);
      return restored;
    },
    auditedRows: (session, record) => userAuditRows(session.existing, record, 'update'),
    toData: (record) => toUserData(record, record.assignments, record.employee),
  };
}

/** The branch a user starts in must be one their assignments reach. A null clears it. */
function defaultBranchCommand(
  deps: AdminDeps,
  id: string,
  branchId: string | null,
): WriteCommand<UserActiveInput, UserAdminRecord> {
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'catalogue', key: EDIT_USERS },
    schema: userActiveSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadUser(tx, id, deps.units),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      if (branchId !== null) {
        const reach = await scopeBranchIds(
          deps.resolver,
          { tenantId: session.auth.tenantId, userId: existing.id },
          existing.assignments,
        );
        if (!reach.has(branchId)) {
          throw fieldError('branchId', 'Choose a branch this user can work in.');
        }
      }
      const saved = await saveDefaultBranchIfVersion(session.tx, existing, branchId, session.stamp);
      if (!saved) {
        return 'conflict';
      }
      return { ...existing, ...saved, assignmentChanges: { inserted: [], deleted: [] } };
    },
    auditedRows: (session, record) => userAuditRows(session.existing, record, 'update'),
    toData: (record) => toUserData(record, record.assignments, record.employee),
  };
}

/** The command that makes a role; the Users admin and the demo seed both run it. */
export function createRoleCommand(
  catalogue: PermissionCatalogue,
): WriteCommand<CreateRoleInput, RoleAdminRecord> {
  return {
    module: 'access',
    entity: 'role',
    permission: { kind: 'catalogue', key: permissionKey(rolesSave) },
    schema: createRoleSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const id = uuidv7();
      const created = await insertRoleRecord(session.tx, {
        id,
        code: session.input.code,
        name: session.input.name,
        stamp: session.stamp,
      });
      const keys = knownKeys(catalogue, session.input.permissionKeys);
      const grantChanges = await replaceGrants(session.tx, created.id, keys, session.stamp);
      return { ...created, permissionKeys: keys, grantChanges };
    },
    auditedRows: (_session, record) => roleAuditRows(null, record, 'insert'),
    toData: (record) => toRoleData(record, record.permissionKeys),
    uniqueField: { field: 'code', message: 'Code is already in use.' },
  };
}

function updateRoleCommand(
  deps: AdminDeps,
  id: string,
): WriteCommand<UpdateRoleInput, RoleAdminRecord> {
  return {
    module: 'access',
    entity: 'role',
    permission: { kind: 'catalogue', key: permissionKey(rolesEdit) },
    schema: updateRoleSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      await lockManagerChanges(tx);
      return loadRole(tx, id);
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const saved = await saveRoleNameIfVersion(
        session.tx,
        session.existing,
        session.input.name,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      const keys = knownKeys(deps.catalogue, session.input.permissionKeys);
      const grantChanges = await replaceGrants(session.tx, saved.id, keys, session.stamp);
      await assertManagerRemains(session.tx, 'permissionKeys');
      return { ...saved, permissionKeys: keys, grantChanges };
    },
    auditedRows: (session, record) => roleAuditRows(session.existing, record, 'update'),
    toData: (record) => toRoleData(record, record.permissionKeys),
  };
}

function deactivateRoleCommand(id: string): WriteCommand<RoleActiveInput, RoleAdminRecord> {
  return {
    module: 'access',
    entity: 'role',
    permission: { kind: 'catalogue', key: permissionKey(rolesEdit) },
    schema: roleActiveSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      await lockManagerChanges(tx);
      return loadRole(tx, id);
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const saved = await saveRoleActiveIfVersion(
        session.tx,
        session.existing,
        false,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      await assertManagerRemains(session.tx, 'active');
      return {
        ...saved,
        permissionKeys: session.existing.permissionKeys,
        grantChanges: { inserted: [], deleted: [] },
      };
    },
    auditedRows: (session, record) => roleAuditRows(session.existing, record, 'update'),
    toData: (record) => toRoleData(record, record.permissionKeys),
  };
}

function reactivateRoleCommand(id: string): WriteCommand<RoleActiveInput, RoleAdminRecord> {
  return {
    module: 'access',
    entity: 'role',
    permission: { kind: 'catalogue', key: permissionKey(rolesEdit) },
    schema: roleActiveSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadRole(tx, id),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const saved = await saveRoleActiveIfVersion(
        session.tx,
        session.existing,
        true,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      return {
        ...saved,
        permissionKeys: session.existing.permissionKeys,
        grantChanges: { inserted: [], deleted: [] },
      };
    },
    auditedRows: (session, record) => roleAuditRows(session.existing, record, 'update'),
    toData: (record) => toRoleData(record, record.permissionKeys),
  };
}

export interface CountedPage<T> {
  rows: T[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

interface ParsedList<Sort extends string> {
  status: 'active' | 'inactive';
  search?: string;
  page: number;
  pageSize: number;
  sortField: Sort;
  sortDirection: 'asc' | 'desc';
}

export function guard(
  deps: AdminDeps,
  principal: AdminPrincipal,
  key: string,
): asserts principal is ReadyPrincipal {
  assertCan(deps, principal, key);
  if (principal.auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
}

function toDirectoryFilter<Sort extends string>(query: ParsedList<Sort>) {
  return {
    active: query.status === 'active',
    search: query.search,
    page: query.page,
    pageSize: query.pageSize,
    sortField: query.sortField,
    sortDirection: query.sortDirection,
  };
}

async function listDirectory<Sort extends string, T>(
  deps: AdminDeps,
  principal: AdminPrincipal,
  key: string,
  parse: (query: unknown) =>
    | { success: true; data: ParsedList<Sort> }
    | {
        success: false;
        error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] };
      },
  query: unknown,
  load: (
    tx: AppDatabase,
    filter: ReturnType<typeof toDirectoryFilter<Sort>>,
  ) => Promise<CountedPage<T>>,
): Promise<{ data: CountedPage<T> }> {
  guard(deps, principal, key);
  const parsed = parse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  return read(deps, principal, async (tx) => ({
    data: await load(tx, toDirectoryFilter(parsed.data)),
  }));
}

export function assertCan(
  deps: AdminDeps,
  principal: AdminPrincipal,
  key: string,
): asserts principal is ReadyPrincipal {
  if (!principal.auth || !principal.scope) {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
  assertPermission({
    catalogue: deps.catalogue,
    granted: principal.permissions,
    permission: key,
    auth: principal.auth,
    scope: principal.scope,
  });
}

export function caller(deps: AdminDeps, principal: ReadyPrincipal): WriteCaller {
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope: principal.scope,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}

export function read<T>(
  deps: AdminDeps,
  principal: ReadyPrincipal,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withAccessTransaction(
    deps.db,
    { tenantId: principal.auth.tenantId, userId: principal.auth.userId },
    deps.resolver,
    run,
    { assignment: principal.auth.assignment },
  );
}

export async function loadUser(
  tx: AppDatabase,
  id: string,
  units: UnitDirectory | undefined,
): Promise<UserAdminRecord | null> {
  const user = await findUser(tx, id);
  if (!user) {
    return null;
  }
  return {
    ...user,
    assignments: await assignmentsFor(tx, user.id, units),
    assignmentChanges: { inserted: [], deleted: [] },
    employee: await employeeOf(tx, user.employeeCode),
  };
}

function employeeOf(tx: AppDatabase, code: string): Promise<EmployeeSummary | null> {
  return findEmployeeSummaryByCode(tx, code);
}

async function loadRole(tx: AppDatabase, id: string): Promise<RoleAdminRecord | null> {
  const current = await findRole(tx, id);
  if (!current) {
    return null;
  }
  const grants = await listGrants(tx, [current.id]);
  return {
    ...current,
    permissionKeys: keysFor(grants, current.id),
    grantChanges: { inserted: [], deleted: [] },
  };
}

async function assignmentsFor(
  tx: AppDatabase,
  userId: string,
  units: UnitDirectory | undefined,
): Promise<AssignmentView[]> {
  return withUnits(tx, units, await listAssignmentViews(tx, [userId]));
}

/** Adds the level, code and name of each regional assignment's unit, for the admin read. */
async function withUnits(
  tx: AppDatabase,
  units: UnitDirectory | undefined,
  views: AssignmentView[],
): Promise<AssignmentView[]> {
  const ids = views.flatMap((row) => (row.level === 'unit' && row.unitId ? [row.unitId] : []));
  if (!units || ids.length === 0) {
    return views;
  }
  const found = await units.describe(tx, ids);
  return views.map((row) => {
    const unit = row.unitId ? found.get(row.unitId) : undefined;
    return unit ? { ...row, unit } : row;
  });
}

async function assertKnownRoles(tx: AppDatabase, roleIds: readonly string[]): Promise<void> {
  const unique = [...new Set(roleIds)];
  if (unique.length === 0) {
    return;
  }
  const found = await findRoles(tx, unique);
  if (found.length !== unique.length) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'assignments', message: 'Choose a role in this organisation.' }],
    });
  }
}

/**
 * A regional assignment must name an existing, active, non-hidden division, region zone, region or zone.
 * Units in `held`, the user's assignments before an edit, are not checked again, so a user whose
 * region was made inactive later can still be edited. Create and reactivate pass nothing as held.
 */
async function assertAssignableUnits(
  units: UnitDirectory | undefined,
  tx: AppDatabase,
  drafts: readonly Pick<AssignmentDraft, 'level' | 'unitId'>[],
  held: readonly Pick<AssignmentDraft, 'level' | 'unitId'>[] = [],
): Promise<void> {
  const kept = new Set(unitIdsOf(held));
  const wanted = unitIdsOf(drafts).filter((id) => !kept.has(id));
  if (wanted.length === 0) {
    return;
  }
  const allowed = units ? await units.assignable(tx, wanted) : new Set<string>();
  if (wanted.some((id) => !allowed.has(id))) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [
        {
          field: 'assignments',
          message: 'Choose an active division, region zone, region or zone in this organisation.',
        },
      ],
    });
  }
}

function unitIdsOf(rows: readonly Pick<AssignmentDraft, 'level' | 'unitId'>[]): string[] {
  return rows.flatMap((row) => (row.level === 'unit' && row.unitId ? [row.unitId] : []));
}

/**
 * Namespace for the per-tenant manager lock.
 * Two-int key: pg_advisory_xact_lock(872164, hashtext(tenant_id::text)).
 * tenant_id is the verified `app.tenant_id` on this transaction, not a client value.
 * 872164 is reserved for this guard. Do not reuse it.
 *
 * Under READ COMMITTED the count in `assertManagerRemains` can still see another
 * open transaction's manager as active. User deactivate, role permission edits,
 * role deactivate, and user scope or role-assignment edits call `lockManagerChanges`
 * once, from `load`, before that count and before any read or write it depends on.
 * `executeWrite` runs `load` and `write` in the same transaction, so the lock is
 * held through the guard.
 */
const ACCESS_MANAGER_LOCK_NAMESPACE = 872_164;

async function assertManagerRemains(tx: AppDatabase, field: string): Promise<void> {
  const holders = await countActiveGrantHolders(tx, MANAGE_USERS);
  if (holders === 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: LOCKOUT }],
    });
  }
}

async function lockManagerChanges(tx: AppDatabase): Promise<void> {
  await lockTenantManagerChanges(tx, ACCESS_MANAGER_LOCK_NAMESPACE);
}

function knownKeys(catalogue: PermissionCatalogue, keys: readonly string[]): string[] {
  if (keys.some((key) => catalogue.isInternal(key))) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'permissionKeys', message: 'A role cannot carry a system permission.' }],
    });
  }
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const key of keys) {
    if (!catalogue.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(key);
  }
  return kept.sort();
}

export function normalizeAssignments(rows: readonly AssignmentInput[]): AssignmentDraft[] {
  return rows.map((row) => ({
    level: row.level,
    roleId: row.roleId,
    branchId: row.level === 'branch' ? (row.branchId ?? null) : null,
    companyId: row.level === 'company' ? (row.companyId ?? null) : null,
    unitId: row.level === 'unit' ? (row.unitId ?? null) : null,
  }));
}

function keysFor(grants: readonly GrantRow[], roleId: string): string[] {
  return grants
    .filter((row) => row.roleId === roleId)
    .map((row) => row.permissionKey)
    .sort();
}

/** CO is corporate, RO is regional, BR is branch or company. The widest assignment decides. */
export function userClassOf(levels: readonly AssignmentView['level'][]): UserClass {
  if (levels.includes('corporate')) {
    return 'CO';
  }
  return levels.includes('unit') ? 'RO' : 'BR';
}

/**
 * Workforce exit wins: an employee Workforce made inactive is blocked whether or not the exit consumer has
 * deactivated the user yet, because the session check already refuses them.
 */
function accessStateOf(
  user: UserRecord,
  employee: EmployeeSummary | null,
): UserData['accessState'] {
  if (employee?.status === 'inactive') {
    return 'blocked-workforce-exit';
  }
  if (!user.active) {
    return 'inactive';
  }
  return user.lastSignInAt === null ? 'first-sign-in-pending' : 'active';
}

export function toUserData(
  user: UserRecord,
  assignments: readonly AssignmentView[],
  employee: EmployeeSummary | null,
): UserData {
  const own = assignments.filter((row) => row.userId === user.id);
  return {
    userClass: userClassOf(own.map((row) => row.level)),
    defaultBranchId: user.defaultBranchId,
    accessState: accessStateOf(user, employee),
    userKind: user.userKind,
    lastSignInAt: user.lastSignInAt?.toISOString() ?? null,
    employee: employee
      ? {
          code: employee.code,
          name: employee.fullName,
          designation: employee.designation,
          status: employee.status === 'active' ? 'active' : 'inactive',
        }
      : null,
    id: user.id,
    employeeCode: user.employeeCode,
    email: user.email,
    displayName: user.displayName,
    active: user.active,
    version: user.version,
    updatedAt: user.updatedAt.toISOString(),
    assignments: assignments
      .filter((row) => row.userId === user.id)
      .map((row) => ({
        id: row.id,
        level: row.level,
        roleId: row.roleId,
        roleCode: row.roleCode,
        roleName: row.roleName,
        branchId: row.branchId,
        companyId: row.companyId,
        unitId: row.unitId,
        unitLevel: row.unit?.level ?? null,
        unitCode: row.unit?.code ?? null,
        unitName: row.unit?.name ?? null,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function toRoleData(
  current: RoleRecord,
  permissionKeys: readonly string[],
  userCount?: number,
): RoleData {
  return {
    id: current.id,
    code: current.code,
    name: current.name,
    active: current.active,
    version: current.version,
    updatedAt: current.updatedAt.toISOString(),
    permissionKeys: [...permissionKeys].sort(),
    ...(userCount === undefined ? {} : { userCount }),
  };
}

export function userAuditRows(
  before: UserAdminRecord | null,
  after: UserAdminRecord,
  action: 'insert' | 'update',
): AuditedRow[] {
  return [
    {
      entity: 'app_user',
      entityId: after.id,
      action,
      branchId: null,
      fields: [
        valueField('employee_code', before?.employeeCode, after.employeeCode, before === null),
        valueField('display_name', before?.displayName, after.displayName, before === null),
        valueField('email', before?.email, after.email, before === null),
        valueField('active', before?.active, after.active, before === null),
        valueField(
          'default_branch_id',
          before?.defaultBranchId,
          after.defaultBranchId,
          before === null,
        ),
        // Only a supplier user's row names its kind and party, so a staff user's row is as it was.
        ...(after.userKind === 'supplier'
          ? [
              valueField('user_kind', before?.userKind, after.userKind, before === null),
              valueField('party_id', before?.partyId, after.partyId, before === null),
            ]
          : []),
      ],
    },
    ...after.assignmentChanges.deleted.map(assignmentAudit(after.id, 'delete')),
    ...after.assignmentChanges.inserted.map(assignmentAudit(after.id, 'insert')),
    ...(after.passwordIssue ? [passwordIssueAudit(after.passwordIssue)] : []),
  ];
}

/** Who issued it comes from the audit actor and for whom from user_id; the identity check is recorded here. */
function passwordIssueAudit(row: PasswordIssueRecord): AuditedRow {
  return {
    entity: 'password_issue',
    entityId: row.id,
    action: 'insert',
    branchId: null,
    fields: [
      valueField('user_id', undefined, row.userId, true),
      valueField('reason', undefined, row.reason, true),
      valueField('checked_by', undefined, row.checkedBy, true),
      valueField('check_method', undefined, row.checkMethod, true),
      valueField('checked_at', undefined, row.checkedAt.toISOString(), true),
    ],
  };
}

function identityCheckColumns(check: IdentityCheckInput) {
  return {
    checkedBy: check.checkedBy,
    checkMethod: check.method,
    checkedAt: new Date(check.checkedAt),
  };
}

function toIdentityCheck(check: IdentityCheckInput) {
  return { checkedBy: check.checkedBy, method: check.method, checkedAt: new Date(check.checkedAt) };
}

export function toIssue(input: {
  temporaryPassword: string;
  expiresAt: Date;
}): TemporaryPasswordIssue {
  return { temporaryPassword: input.temporaryPassword, expiresAt: input.expiresAt.toISOString() };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function fieldError(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function roleAuditRows(
  before: RoleAdminRecord | null,
  after: RoleAdminRecord,
  action: 'insert' | 'update',
): AuditedRow[] {
  return [
    {
      entity: 'role',
      entityId: after.id,
      action,
      branchId: null,
      fields: [
        valueField('code', before?.code, after.code, before === null),
        valueField('name', before?.name, after.name, before === null),
        valueField('active', before?.active, after.active, before === null),
        // The rights before and after, whole. The per-key rows below say which keys moved.
        valueField(
          'permission_keys',
          before?.permissionKeys,
          after.permissionKeys,
          before === null,
        ),
      ],
    },
    ...after.grantChanges.deleted.map(grantAudit('delete')),
    ...after.grantChanges.inserted.map(grantAudit('insert')),
  ];
}

function assignmentAudit(userId: string, action: 'insert' | 'delete') {
  return (row: AssignmentChange['inserted'][number]): AuditedRow => ({
    entity: 'scope_assignment',
    entityId: row.id,
    action,
    branchId: null,
    fields: [
      valueField(
        'user_id',
        action === 'delete' ? userId : undefined,
        action === 'insert' ? userId : undefined,
        action === 'insert',
      ),
      valueField(
        'role_id',
        action === 'delete' ? row.roleId : undefined,
        action === 'insert' ? row.roleId : undefined,
        action === 'insert',
      ),
      valueField(
        'level',
        action === 'delete' ? row.level : undefined,
        action === 'insert' ? row.level : undefined,
        action === 'insert',
      ),
      valueField(
        'branch_id',
        action === 'delete' ? row.branchId : undefined,
        action === 'insert' ? row.branchId : undefined,
        action === 'insert',
      ),
      valueField(
        'company_id',
        action === 'delete' ? row.companyId : undefined,
        action === 'insert' ? row.companyId : undefined,
        action === 'insert',
      ),
      valueField(
        'unit_id',
        action === 'delete' ? row.unitId : undefined,
        action === 'insert' ? row.unitId : undefined,
        action === 'insert',
      ),
    ],
  });
}

function grantAudit(action: 'insert' | 'delete') {
  return (row: GrantRow): AuditedRow => ({
    entity: 'role_permission',
    entityId: row.id,
    action,
    branchId: null,
    fields: [
      valueField(
        'permission_key',
        action === 'delete' ? row.permissionKey : undefined,
        action === 'insert' ? row.permissionKey : undefined,
        action === 'insert',
      ),
    ],
  });
}

function valueField(
  field: string,
  before: AuditValue | undefined,
  after: AuditValue | undefined,
  insert: boolean,
): AuditField {
  if (insert) {
    return { field, after: after ?? null };
  }
  if (after === undefined) {
    return { field, before: before ?? null };
  }
  return { field, before: before ?? null, after };
}

export function invalid(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: fieldsFromIssues(issues),
  });
}

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

export function mapIdentity(error: unknown): Error {
  if (error instanceof IdentityDirectoryError) {
    return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields:
        error.valueIssues.length > 0
          ? [...error.valueIssues]
          : [{ field: error.field, message: error.message }],
    });
  }
  return error instanceof Error ? error : new Error('The identity provider failed.');
}
