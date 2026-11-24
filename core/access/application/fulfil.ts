import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { stripClientScope } from '@loomtiq/write';
import {
  findEmployeeSummaryByCode,
  readAccessRequestState,
  readAccessRequestView,
} from '@loomtiq/workforce';
import {
  fulfilAccessRequestSchema,
  type FulfilAccessRequestInput,
  type FulfilAccessRequestResult,
  type TemporaryPasswordIssue,
} from '@loomtiq/contracts';
import { usersSave } from '../domain/permissions';
import { findUserByEmployeeCode } from '../infra/repository';
import {
  ensureSeat,
  fieldError,
  guard,
  invalid,
  loadUser,
  normalizeAssignments,
  notFound,
  provisionUser,
  read,
  toUserData,
  type AdminDeps,
  type AdminPrincipal,
  type ReadyPrincipal,
} from './admin';
import { scopeBranchIds } from './scope-branches';

const SAVE_USERS = permissionKey(usersSave);

/** The Workforce mark is tried this many times before the request is left open for a retry of the call. */
const MARK_ATTEMPTS = 3;
const MARK_BACKOFF_MS = 200;

/**
 * Gives an employee access from a Workforce request.
 *
 * - The request, and the employee it is for, are read from Workforce. The employee's code, name and
 *   status are never typed in again.
 * - An open request with no user makes one (`provisionUser`: plan seat, IAM login with a temporary
 *   password, `app_user` with assignments and default branch), then marks the request fulfilled.
 * - Workforce and access cannot share a transaction (rule 2), so the mark comes after the commit and is
 *   retried. A failure leaves "user created, request still open", never the reverse. The call
 *   still succeeds, because the temporary password must reach the administrator, and a later
 *   call on the same request finishes the mark.
 * - A request that is already fulfilled, or open with a user already made for that employee,
 *   returns the existing user with `issued: null`: the password was shown once and is never stored.
 */
export async function fulfilAccessRequest(
  deps: AdminDeps,
  principal: AdminPrincipal,
  requestId: string,
  body: unknown,
): Promise<FulfilAccessRequestResult> {
  guard(deps, principal, SAVE_USERS);
  const mark = deps.markAccessRequestFulfilled;
  if (!mark) {
    throw new Error('Access requests cannot be fulfilled: the host did not provide the Workforce mark.');
  }
  const parsed = fulfilAccessRequestSchema.safeParse(stripClientScope(body));
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const workforce = { db: deps.db, auth: principal.auth, resolver: deps.resolver };
  const request = await readAccessRequestView(workforce, requestId);
  if (!request) {
    throw notFound();
  }
  if (request.state === 'cancelled') {
    throw fieldError('request', 'This access request was cancelled.');
  }
  const existing = await read(deps, principal, async (tx) => {
    const user = await findUserByEmployeeCode(tx, request.employee.code);
    return user ? loadUser(tx, user.id, deps.units) : null;
  });
  if (existing) {
    // The user was made by an earlier call. An inactive one is not given access again here: the
    // request stays as it is, and an administrator reactivates the user.
    if (!existing.active) {
      throw fieldError(
        'request',
        'This employee already has a user that is inactive. Reactivate the user instead.',
      );
    }
    // A replay never lets a user stand outside the plan: it takes the seat the user should hold.
    await ensureSeat(deps, principal, existing.id);
    // Finish the mark if it is still open.
    if (request.state === 'open') {
      await markWithRetry(deps, mark, principal.auth.tenantId, requestId);
    }
    return { data: toUserData(existing, existing.assignments, existing.employee), issued: null };
  }
  if (request.state === 'fulfilled') {
    throw fieldError(
      'request',
      'This access request is already fulfilled, but no user exists for the employee. Ask Workforce to raise a new request.',
    );
  }
  const input = parsed.data;
  const created = await provisionUser(deps, principal, {
    parsed: {
      employeeCode: request.employee.code,
      displayName: request.employee.name,
      email: input.email,
      identityCheck: input.identityCheck,
      assignments: input.assignments,
    },
    body: {
      employeeCode: request.employee.code,
      displayName: request.employee.name,
      email: input.email,
      identityCheck: input.identityCheck,
      assignments: input.assignments,
    },
    defaultBranchId: input.defaultBranchId,
    check: (tx) =>
      employeeAndBranchChecks(deps, principal, tx, requestId, request.employee.code, input),
  });
  await markWithRetry(deps, mark, principal.auth.tenantId, requestId);
  return {
    data: created.data as FulfilAccessRequestResult['data'],
    issued: created.issued as TemporaryPasswordIssue,
  };
}

/** The employee is active now, and the default branch is one the new assignments reach. */
async function employeeAndBranchChecks(
  deps: AdminDeps,
  principal: ReadyPrincipal,
  tx: AppDatabase,
  requestId: string,
  code: string,
  input: FulfilAccessRequestInput,
): Promise<void> {
  // Read again inside the write: Workforce may have cancelled the request since it was first read.
  if ((await readAccessRequestState(tx, requestId)) === 'cancelled') {
    throw fieldError('request', 'This access request was cancelled.');
  }
  const employee = await findEmployeeSummaryByCode(tx, code);
  if (employee?.status !== 'active') {
    throw fieldError('employee', 'Make the employee active in Workforce before giving access.');
  }
  if (input.defaultBranchId !== null) {
    const reach = await scopeBranchIds(
      deps.resolver,
      { tenantId: principal.auth.tenantId, userId: principal.auth.userId },
      normalizeAssignments(input.assignments),
    );
    if (!reach.has(input.defaultBranchId)) {
      throw fieldError('defaultBranchId', 'Choose a branch this user can work in.');
    }
  }
}

async function markWithRetry(
  deps: AdminDeps,
  mark: NonNullable<AdminDeps['markAccessRequestFulfilled']>,
  tenantId: string,
  requestId: string,
): Promise<void> {
  let last: unknown;
  for (let attempt = 1; attempt <= MARK_ATTEMPTS; attempt += 1) {
    try {
      await mark(tenantId, requestId);
      return;
    } catch (error) {
      last = error;
      if (attempt < MARK_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, MARK_BACKOFF_MS * attempt));
      }
    }
  }
  deps.report?.(
    `The user for access request ${requestId} was made, but Workforce could not mark the request fulfilled after ${MARK_ATTEMPTS} tries: ${
      last instanceof Error ? last.message : String(last)
    }. Call fulfil again on the request to finish it.`,
  );
}
