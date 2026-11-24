import { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCommand,
} from '@loomtiq/write';
import { setOwnDefaultBranchSchema } from '@loomtiq/contracts';
import { findUser, saveDefaultBranchIfVersion, type UserRecord } from '../infra/repository';
import type { AccessPrincipal } from './principal';

export interface ProfileWriteDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
}

const ownBranchMessage = 'Choose one of your branches.';

function branchRefused(message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'branchId', message }],
  });
}

/**
 * `PATCH /auth/default-branch`: the signed-in user sets their own default branch,
 * the same `default_branch_id` an administrator sets, audited as a field change on the user.
 * `offered` is what `GET /auth/branches` lists: the active branches the user's scope reaches. Any
 * other id, an inactive branch included, is `WRITE-001` on `branchId`. `null` clears the default.
 * `current` is the user as this request read them; a change made since is `WRITE-003`.
 */
export async function setOwnDefaultBranch(
  deps: ProfileWriteDeps,
  principal: AccessPrincipal,
  current: UserRecord,
  offered: readonly string[],
  body: unknown,
): Promise<void> {
  // `branchId` is a client scope key the write pipeline strips from every body. Here it is the
  // value being set, so it is read first and the pipeline is given an empty body.
  const parsed = setOwnDefaultBranchSchema.safeParse(body);
  if (!parsed.success) {
    throw branchRefused(parsed.error.issues[0]?.message ?? ownBranchMessage);
  }
  const branchId = parsed.data.branchId;
  if (branchId !== null && !offered.includes(branchId)) {
    throw branchRefused(ownBranchMessage);
  }
  if (!principal.auth || !principal.scope) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Missing permission to save a profile.');
  }
  await executeWrite(
    {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      auth: principal.auth,
      granted: principal.permissions,
      scope: principal.scope,
      actor: { type: 'user', id: principal.userId, label: principal.loginId },
    },
    ownDefaultBranchCommand(principal.userId, current.version, branchId),
    {},
  );
}

function ownDefaultBranchCommand(
  userId: string,
  version: number,
  branchId: string | null,
): WriteCommand<Record<string, never>, UserRecord> {
  return {
    module: 'access',
    entity: 'app_user',
    permission: { kind: 'authenticated' },
    schema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
    // The version this request read: a change made since then is a conflict, as on the admin route.
    expectedVersion: () => version,
    load: (tx) => findUser(tx, userId),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const saved = await saveDefaultBranchIfVersion(
        session.tx,
        session.existing,
        branchId,
        session.stamp,
      );
      return saved ?? 'conflict';
    },
    auditedRows: (session, record) => [
      {
        entity: 'app_user',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          {
            field: 'default_branch_id',
            before: session.existing?.defaultBranchId ?? null,
            after: record.defaultBranchId,
          },
        ],
      },
    ],
    toData: () => null,
  };
}
