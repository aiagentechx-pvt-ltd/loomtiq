import { z } from 'zod';
import {
  assertAssignmentInScope,
  assertPermission,
  AuthError,
  AuthErrorCode,
} from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
} from './envelope';
import type { WriteCaller, WritePermission } from './pipeline';
import { stripClientScope } from './scope';

export async function assertAllowed(input: {
  caller: WriteCaller;
  permission: WritePermission;
  tx: AppDatabase;
  auth: VerifiedAuthContext;
}): Promise<void> {
  const { caller, permission, tx, auth } = input;
  if (permission.kind === 'internal') {
    await permission.allow(tx, auth);
    return;
  }
  if (!caller.scope) {
    const key = permission.kind === 'catalogue' ? permission.key : 'authenticated';
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
  if (permission.kind === 'authenticated') {
    assertAssignmentInScope(auth, caller.scope);
    return;
  }
  assertPermission({
    catalogue: caller.catalogue,
    granted: caller.granted,
    permission: permission.key,
    auth,
    scope: caller.scope,
  });
}

export function parseWriteBody<TInput>(schema: z.ZodType<TInput>, body: unknown): TInput {
  const parsed = schema.safeParse(stripClientScope(body));
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}
