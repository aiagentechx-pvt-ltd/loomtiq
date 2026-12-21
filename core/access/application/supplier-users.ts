import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  type CommandDefinition,
  type CommandSession,
  type WriteFailureBody,
} from '@loomtiq/write';
import { employeeAccessState } from '@loomtiq/workforce';
import {
  inviteSupplierUserResultSchema,
  inviteSupplierUserSchema,
  supplierUserErrors,
  type InviteSupplierUserResult,
} from '@loomtiq/contracts';
import {
  firstKeyOutside,
  inviteCommandBody,
  inviteCommandSchema,
  loginStartsWithSupplierCode,
  type InviteCommandBody,
} from '../domain/supplier-users';
import { supplierUsersSave } from '../domain/permissions';
import { employeeCodeTaken, findRole, listGrants } from '../infra/repository';
import {
  assertCan,
  caller,
  fieldError,
  insertNewUser,
  invalid,
  mapIdentity,
  todayFor,
  toIssue,
  userAuditRows,
  type AdminDeps,
  type AdminPrincipal,
  type ReadyPrincipal,
} from './admin';
import { assertSeatFree } from './seats';
import { activeSupplier, type SupplierParty } from './suppliers';

const SAVE_SUPPLIER_USERS = permissionKey(supplierUsersSave);

type SupplierUserError = (typeof supplierUserErrors)[keyof typeof supplierUserErrors];

/** What the receipt keeps. The temporary password is not in it: it is shown once and never stored. */
const storedResultSchema = inviteSupplierUserResultSchema.omit({ issued: true });
type StoredResult = Omit<InviteSupplierUserResult, 'issued'>;

interface NewLogin {
  readonly userId: string;
  readonly temporaryPassword: string;
  readonly expiresAt: Date;
}

/** A coded refusal from `supplierUserErrors`: `WRITE-001` on one field, answered with the contract's code. */
class SupplierUserRefusal extends WriteError {
  readonly refusalCode: SupplierUserError['code'];

  constructor(error: SupplierUserError, field: string, value: string) {
    super(WriteErrorCode.invalid, error.message, {
      fields: [{ field, message: `${error.message} (${value})` }],
    });
    this.name = 'SupplierUserRefusal';
    this.refusalCode = error.code;
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusalCode };
  }
}

/**
 * A buyer makes a login for one person at an active supplier, for branches in the buyer's scope,
 * with a role that holds only supplier keys (ADR-0031 D3).
 *
 * One command with a receipt that holds `{ userId, loginId }` and never the password. The receipt is
 * read before the IAM login is made, so a repeat of the same command returns the same user with
 * `issued: null` and makes no second login, and the same command id with another body is
 * `idempotency_conflict`. The checks, the IAM login, the seat, the user and its audit rows are one
 * transaction; a failure after the login removes it, so nothing is left behind.
 */
export async function inviteSupplierUser(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<InviteSupplierUserResult> {
  // The key alone is needed: a buyer at one branch may invite, so there is no corporate check here.
  assertCan(deps, principal, SAVE_SUPPLIER_USERS);
  // `branchIds` is a client scope key, which the write pipeline strips from every body. Parse the wire
  // body here, then send the pipeline its own body, where the branches travel as `branches`.
  const parsed = inviteSupplierUserSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const today = await todayFor(deps, principal);
  const made: { login?: NewLogin } = {};
  let stored: StoredResult;
  try {
    stored = (
      await executeCommand(
        caller(deps, principal),
        inviteCommand(deps, principal, { today, made }),
        inviteCommandBody(parsed.data),
      )
    ).data;
  } catch (error) {
    await discardNewLogin(deps, made.login);
    throw error;
  }
  if (made.login && made.login.userId !== stored.userId) {
    // Another call with this command id committed first: its user stands, and this login is surplus.
    await discardNewLogin(deps, made.login);
    return { ...stored, issued: null };
  }
  return { ...stored, issued: made.login ? toIssue(made.login) : null };
}

function inviteCommand(
  deps: AdminDeps,
  principal: ReadyPrincipal,
  { today, made }: { today: string; made: { login?: NewLogin } },
): CommandDefinition<InviteCommandBody, StoredResult> {
  return {
    module: 'access',
    name: 'invite-supplier-user',
    permission: { kind: 'catalogue', key: SAVE_SUPPLIER_USERS },
    schema: inviteCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: storedResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      const supplier = await assertInvitable(deps, session, today);
      try {
        made.login = await deps.identity.createLogin({
          organizationId: principal.auth.tenantId,
          loginId: input.loginId,
          name: input.displayName,
          identityCheck: {
            checkedBy: input.identityCheck.checkedBy,
            method: input.identityCheck.method,
            checkedAt: new Date(input.identityCheck.checkedAt),
          },
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      const record = await insertNewUser(tx, session.stamp, {
        userId: made.login.userId,
        units: deps.units,
        productKey: deps.productKey,
        today,
        defaultBranchId: input.defaultBranchId,
        employeeCode: input.loginId,
        email: null,
        displayName: input.displayName,
        identityCheck: input.identityCheck,
        drafts: input.branches.map((branchId) => ({
          level: 'branch',
          roleId: input.roleId,
          branchId,
          companyId: null,
          unitId: null,
        })),
        userKind: 'supplier',
        partyId: supplier.id,
      });
      return {
        result: { commandId: input.commandId, userId: record.id, loginId: record.employeeCode },
        auditedRows: userAuditRows(null, record, 'insert'),
      };
    },
  };
}

/** Every refusal of the invitation, in the order the README lists them, all before IAM holds anything. */
async function assertInvitable(
  deps: AdminDeps,
  session: CommandSession<InviteCommandBody>,
  today: string,
): Promise<SupplierParty> {
  const { tx, input } = session;
  // The same check as a sign-in: a supplier that is active, and a plan that holds the portals feature.
  const supplier = await activeSupplier(tx, deps, { partyId: input.partyId });
  if (!supplier) {
    throw new SupplierUserRefusal(
      supplierUserErrors.partyNotActiveSupplier,
      'partyId',
      input.partyId,
    );
  }
  if (!loginStartsWithSupplierCode(input.loginId, supplier.code)) {
    throw new SupplierUserRefusal(
      supplierUserErrors.loginIdNeedsSupplierCode,
      'loginId',
      input.loginId,
    );
  }
  // Checked as the session check does: any employee row, active or not, owns the code.
  const workforce = await employeeAccessState(tx, input.loginId);
  if (workforce === 'active' || workforce === 'inactive') {
    throw new SupplierUserRefusal(
      supplierUserErrors.loginIdIsEmployeeCode,
      'loginId',
      input.loginId,
    );
  }
  const role = await findRole(tx, input.roleId);
  if (!role?.active) {
    throw fieldError('roleId', `Role ${input.roleId} is not an active role in this organisation.`);
  }
  const held = (await listGrants(tx, [role.id])).map((row) => row.permissionKey).sort();
  const tooWide = firstKeyOutside(held, deps.supplierPortal?.roleKeys ?? []);
  if (tooWide !== null) {
    throw new SupplierUserRefusal(supplierUserErrors.supplierRoleTooWide, 'roleId', tooWide);
  }
  const outside = input.branches.find((branchId) => !session.scope.branchIds.includes(branchId));
  if (outside !== undefined) {
    throw new AuthError(AuthErrorCode.outsideScope, `Branch ${outside} is outside your scope.`);
  }
  // IAM refuses a login it already has, but only after it holds one. Check our own users first.
  if (await employeeCodeTaken(tx, input.loginId)) {
    throw fieldError('loginId', `Login ${input.loginId} is already in use.`);
  }
  await assertSeatFree(tx, deps.productKey, today);
  return supplier;
}

/** A login made for an invitation that did not commit is new and unused, so it is removed. */
async function discardNewLogin(deps: AdminDeps, login: NewLogin | undefined): Promise<void> {
  if (!login) {
    return;
  }
  try {
    await deps.identity.discardLogin(login.userId);
  } catch (error) {
    const message = `The invitation could not be saved, and its new login ${login.userId} could not be removed. Remove it from IAM before its login ID can be used again.`;
    deps.report?.(
      `${message} Removal failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new Error(message, { cause: error });
  }
}
