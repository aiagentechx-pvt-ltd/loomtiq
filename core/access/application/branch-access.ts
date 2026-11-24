import { z } from 'zod';
import type { AuditActor } from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { verifiedAuthOnly, type ScopeResolver } from '@loomtiq/tenancy';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createBranchAccessRequestSchema,
  type AuthorisedBranch,
  type BranchAccess,
  type BranchAccessRequest,
  type CreateBranchAccessRequestInput,
} from '@loomtiq/contracts';
import { decideBranchAccess } from '../domain/branch-access';
import { withAccessTransaction } from '../infra/transaction';
import {
  findNewestBranchAccessRequest,
  findUser,
  insertBranchAccessRequest,
  type BranchAccessRequestRecord,
  type UserRecord,
} from '../infra/repository';

export interface BranchAccessDeps {
  db: AppDatabase;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
}

export interface BranchAccessSubject {
  tenantId: string;
  userId: string;
  loginId: string;
}

/**
 * `GET /auth/branch-access`: which no-branch screen the user sees. It answers
 * for any signed-in user; the web app asks only when `GET /auth/branches` is empty. `branches` is
 * the user's own list from `GET /auth/branches`, which names an approved request's branch once the
 * user can work in it.
 */
export async function readBranchAccess(
  deps: BranchAccessDeps,
  who: BranchAccessSubject,
  branches: readonly AuthorisedBranch[],
): Promise<BranchAccess> {
  const { user, newest } = await withAccessTransaction(deps.db, who, deps.resolver, async (tx) => ({
    user: await findUser(tx, who.userId),
    newest: await findNewestBranchAccessRequest(tx, who.userId),
  }));
  if (!user) {
    throw new Error('The signed-in user has no access row.');
  }
  return describe(user, newest, branches);
}

/**
 * `POST /auth/branch-access/requests`. The server writes it for the person, on their own row only:
 * a user with no branch holds no grant, so it is checked as signed in, not by a key. Its corporate
 * assignment only opens the tenant's access tables and grants nothing.
 */
export async function sendBranchAccessRequest(
  deps: BranchAccessDeps,
  who: BranchAccessSubject,
  branches: readonly AuthorisedBranch[],
  body: unknown,
): Promise<BranchAccess> {
  if (branches.length > 0) {
    throw refused('access.branchAccess.error.notNeeded');
  }
  const auth = verifiedAuthOnly({
    tenantId: who.tenantId,
    userId: who.userId,
    assignment: { level: 'corporate' },
  });
  const actor: AuditActor = { type: 'user', id: who.userId, label: who.loginId };
  await executeWrite(
    {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      auth,
      granted: new Set(),
      scope: null,
      actor,
    },
    requestCommand(who.userId),
    body,
  );
  return readBranchAccess(deps, who, branches);
}

function requestCommand(
  userId: string,
): WriteCommand<
  CreateBranchAccessRequestInput,
  BranchAccessRequestRecord & { updatedAt: Date; updatedBy: string }
> {
  return {
    module: 'access',
    entity: 'branch_access_request',
    permission: { kind: 'internal', allow: () => Promise.resolve() },
    schema: createBranchAccessRequestSchema as unknown as z.ZodType<CreateBranchAccessRequestInput>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    // Two requests sent at once meet the unique index on waiting requests.
    uniqueField: { field: 'branchText', message: 'access.branchAccess.error.alreadyWaiting' },
    write: async (session) => {
      const newest = await findNewestBranchAccessRequest(session.tx, userId);
      if (newest?.status === 'waiting') {
        throw refused('access.branchAccess.error.alreadyWaiting');
      }
      const row = await insertBranchAccessRequest(session.tx, {
        userId,
        branchText: session.input.branchText,
        note: session.input.note,
        stamp: session.stamp,
      });
      return { ...row, updatedAt: session.stamp.at, updatedBy: session.actor.label };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'branch_access_request',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'user_id', after: record.userId },
          { field: 'branch_text', after: record.branchText },
          { field: 'note', after: record.note },
          { field: 'status', after: record.status },
        ],
      },
    ],
    toData: () => null,
  };
}

function refused(message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'branchText', message }],
  });
}

function describe(
  user: UserRecord,
  newest: BranchAccessRequestRecord | null,
  branches: readonly AuthorisedBranch[],
): BranchAccess {
  // A lost branch is named only from what the user could read then. When that read failed it is
  // still a withdrawal, with no name.
  const lostBranch =
    user.lastBranchId && user.lastBranchCode !== null && user.lastBranchName !== null
      ? { id: user.lastBranchId, code: user.lastBranchCode, name: user.lastBranchName }
      : null;
  const decision = decideBranchAccess({
    lastBranchId: user.lastBranchId,
    lastBranchAt: user.lastBranchAt,
    newest: newest
      ? {
          status: newest.status,
          sentAt: newest.sentAt,
          branchListed: branches.some((branch) => branch.id === newest.branchId),
        }
      : null,
  });
  return {
    state: decision.state,
    lostBranch: decision.lostBranchId ? lostBranch : null,
    request: decision.showsRequest && newest ? requestData(newest, branches) : null,
  };
}

function requestData(
  row: BranchAccessRequestRecord,
  branches: readonly AuthorisedBranch[],
): BranchAccessRequest {
  const assigned = row.branchId ? branches.find((branch) => branch.id === row.branchId) : undefined;
  return {
    id: row.id,
    branchText: row.branchText,
    note: row.note,
    status: row.status,
    sentAt: row.sentAt.toISOString(),
    answeredAt: row.answeredAt?.toISOString() ?? null,
    deskNote: row.deskNote,
    branch: assigned
      ? { id: assigned.id, code: assigned.code, name: assigned.name, division: assigned.division }
      : null,
  };
}
