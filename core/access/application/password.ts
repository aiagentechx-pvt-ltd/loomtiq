import { ServiceUnavailableException } from '@nestjs/common';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type VersionedRecord,
  type WriteCommand,
} from '@loomtiq/write';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  changePasswordSchema,
  type ChangePasswordInput,
  type PasswordRules,
} from '@loomtiq/contracts';
import { deleteBrowserSessions, deleteOtherBrowserSessions } from '../infra/repository';
import { mapIdentity } from './admin';
import { PasswordChangeRefusedError, type IdentityDirectory } from './identity';
import type { AccessPrincipal } from './principal';

export interface PasswordDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly identity: IdentityDirectory;
}

/**
 * `GET /auth/password-rules`: the rules in force at the signed-in user's customer.
 * They are the customer-level policy values, which is what the change of password and the forced
 * change at first sign-in both enforce, so the checklist on the screen says what will be checked.
 */
export async function readPasswordRules(
  deps: Pick<PasswordDeps, 'identity'>,
  principal: Pick<AccessPrincipal, 'tenantId'>,
): Promise<{ data: PasswordRules }> {
  try {
    const level = await deps.identity.readPolicy({
      organizationId: principal.tenantId,
      application: null,
    });
    const number = (name: string): number => Number(level.values[name]?.value);
    const flag = (name: string): boolean => level.values[name]?.value === true;
    return {
      data: {
        minLength: number('password.minLength'),
        upper: flag('password.upper'),
        lower: flag('password.lower'),
        digit: flag('password.digit'),
        special: flag('password.special'),
        historyCount: number('password.historyCount'),
      },
    };
  } catch (error) {
    throw mapIdentity(error);
  }
}

interface PasswordChangeRecord extends VersionedRecord {
  userId: string;
}

/** Who is changing the password, and how the request came in. */
export interface PasswordChangeCaller {
  /** The browser session making the request. It stays; the user's other sessions end. */
  sessionId: string | null;
  /** That session's refresh token, which IAM keeps valid. */
  refreshToken: string | null;
  client: { ip: string; userAgent: string | null };
}

/**
 * `POST /auth/change-password`. One audited write: the user's other browser sessions
 * go, then IAM checks the current password and the rules and changes the hash. IAM is last, so a
 * refusal rolls the rest back and leaves no audit row. Every rule not met is listed in `fields`.
 */
export async function changeOwnPassword(
  deps: PasswordDeps,
  principal: AccessPrincipal,
  body: unknown,
  from: PasswordChangeCaller,
): Promise<void> {
  if (!principal.auth || !principal.scope) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      'Missing permission to change a password.',
    );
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
    passwordCommand(deps, principal.userId, from),
    body,
  );
}

function passwordCommand(
  deps: PasswordDeps,
  userId: string,
  from: PasswordChangeCaller,
): WriteCommand<ChangePasswordInput, PasswordChangeRecord> {
  return {
    module: 'access',
    entity: 'password_change',
    permission: { kind: 'authenticated' },
    schema: changePasswordSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      if (from.sessionId) {
        await deleteOtherBrowserSessions(session.tx, userId, from.sessionId);
      } else {
        await deleteBrowserSessions(session.tx, userId);
      }
      try {
        await deps.identity.changePassword({
          userId,
          currentPassword: session.input.currentPassword,
          newPassword: session.input.newPassword,
          keepRefreshToken: from.refreshToken,
          client: from.client,
        });
      } catch (error) {
        throw refusal(error);
      }
      return {
        id: uuidv7(),
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.actor.label,
        userId,
      };
    },
    auditedRows: (session, record) => [
      {
        entity: 'password_change',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'user_id', after: record.userId },
          { field: 'reason', after: 'changed' },
        ],
      },
    ],
    toData: () => null,
  };
}

/**
 * The translation-catalogue key of each rule IAM can refuse a new password for. The api sends the
 * key, never IAM's English text; the screen shows the catalogue's text (rule values such as the
 * minimum length come from `GET /auth/password-rules`).
 */
export const passwordRuleKeys: Readonly<Record<string, string>> = {
  'too-short': 'access.password.rule.tooShort',
  'too-long': 'access.password.rule.tooLong',
  'no-upper': 'access.password.rule.noUpper',
  'no-lower': 'access.password.rule.noLower',
  'no-digit': 'access.password.rule.noDigit',
  'no-special': 'access.password.rule.noSpecial',
  'same-as-current': 'access.password.rule.sameAsCurrent',
  'recently-used': 'access.password.rule.recentlyUsed',
};

export const currentPasswordKey = 'access.password.error.current';

/** One `fields` entry per rule not met, all on `newPassword`; a wrong current password is `currentPassword` alone. */
function refusal(error: unknown): Error {
  if (!(error instanceof PasswordChangeRefusedError)) {
    return mapIdentity(error);
  }
  if (error.reason === 'busy') {
    return new ServiceUnavailableException('Too many password checks are in progress.');
  }
  const fields =
    error.reason === 'current-password'
      ? [{ field: 'currentPassword', message: currentPasswordKey }]
      : error.rules.map((rule) => ({
          field: 'newPassword',
          message: passwordRuleKeys[rule.rule] ?? 'access.password.rule.other',
        }));
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}
