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
import {
  updatePreferencesSchema,
  userPreferencesSchema,
  type UpdatePreferencesInput,
  type UserPreferences,
} from '@loomtiq/contracts';
import {
  findUserPreferences,
  saveUserPreferencesLocked,
  type UserPreferenceRecord,
} from '../infra/repository';
import type { AccessPrincipal } from './principal';
import { withAccessTransaction } from '../infra/transaction';

export interface PreferencesDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
}

const emptyPreferences: UserPreferences = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
  savedViews: null,
};

/**
 * `GET /auth/preferences`: the signed-in user's own preferences. Missing keys,
 * and keys that no longer parse, read as `null`. Unknown stored keys are dropped.
 */
export async function readOwnPreferences(
  deps: PreferencesDeps,
  principal: AccessPrincipal,
): Promise<UserPreferences> {
  const stored = await withAccessTransaction(
    deps.db,
    { tenantId: principal.tenantId, userId: principal.userId },
    deps.resolver,
    (tx) => findUserPreferences(tx, principal.userId),
  );
  return preferencesFromStored(stored?.preferences ?? null);
}

/**
 * `PATCH /auth/preferences`: a partial set of the signed-in user's preferences. `null` clears a
 * key; a key not in the body is unchanged. `shellLayout` is refused (ADR-0015). Audited as
 * `user_preference` with the names of the changed keys only. Like `default-branch`, this is a
 * set-to-value write with no `commandId`: a replay sets the same values.
 */
export async function updateOwnPreferences(
  deps: PreferencesDeps,
  principal: AccessPrincipal,
  body: unknown,
): Promise<UserPreferences> {
  if (isRecord(body) && Object.prototype.hasOwnProperty.call(body, 'shellLayout')) {
    throw preferenceRefused('shellLayout', 'The server does not store layouts yet.');
  }
  const parsed = updatePreferencesSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field =
      issue && issue.path.length > 0 ? issue.path.map(String).join('.') : 'body';
    throw preferenceRefused(field, issue?.message ?? 'Invalid preferences.');
  }
  if (!principal.auth || !principal.scope) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Missing permission to save preferences.');
  }
  const result = await executeWrite(
    {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      auth: principal.auth,
      granted: principal.permissions,
      scope: principal.scope,
      actor: { type: 'user', id: principal.userId, label: principal.loginId },
    },
    preferencesCommand(principal.userId, parsed.data),
    {},
  );
  return userPreferencesSchema.parse(result.data);
}

function preferencesCommand(
  userId: string,
  patch: UpdatePreferencesInput,
): WriteCommand<Record<string, never>, UserPreferenceRecord & { changedKeys: readonly string[] }> {
  return {
    module: 'access',
    entity: 'user_preference',
    permission: { kind: 'authenticated' },
    schema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) =>
      saveUserPreferencesLocked(session.tx, {
        userId,
        patch,
        stamp: session.stamp,
      }),
    auditedRows: (_session, record) => [
      {
        entity: 'user_preference',
        entityId: record.id,
        action: 'update',
        branchId: null,
        // Snake-case names only: a layout is noise in the audit trail.
        fields: record.changedKeys.map((key) => ({
          field: auditFieldName(key),
          after: true,
        })),
      },
    ],
    toData: (record) => preferencesFromStored(record.preferences),
  };
}

function preferencesFromStored(stored: Record<string, unknown> | null): UserPreferences {
  if (!stored) {
    return { ...emptyPreferences };
  }
  const startOn = userPreferencesSchema.shape.startOn.safeParse(stored.startOn);
  const home = userPreferencesSchema.shape.home.safeParse(stored.home);
  const quickAccess = userPreferencesSchema.shape.quickAccess.safeParse(stored.quickAccess);
  const pinnedModules = userPreferencesSchema.shape.pinnedModules.safeParse(stored.pinnedModules);
  const shellLayout = userPreferencesSchema.shape.shellLayout.safeParse(stored.shellLayout);
  const savedViews = userPreferencesSchema.shape.savedViews.safeParse(stored.savedViews);
  return {
    startOn: Object.hasOwn(stored, 'startOn') && startOn.success ? startOn.data : null,
    home: Object.hasOwn(stored, 'home') && home.success ? home.data : null,
    quickAccess: Object.hasOwn(stored, 'quickAccess') && quickAccess.success ? quickAccess.data : null,
    pinnedModules:
      Object.hasOwn(stored, 'pinnedModules') && pinnedModules.success ? pinnedModules.data : null,
    shellLayout: Object.hasOwn(stored, 'shellLayout') && shellLayout.success ? shellLayout.data : null,
    savedViews: Object.hasOwn(stored, 'savedViews') && savedViews.success ? savedViews.data : null,
  };
}

function preferenceRefused(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

/** Audit field names are lowercase with underscores (platform/audit). */
function auditFieldName(key: string): string {
  switch (key) {
    case 'startOn':
      return 'start_on';
    case 'quickAccess':
      return 'quick_access';
    case 'pinnedModules':
      return 'pinned_modules';
    case 'shellLayout':
      return 'shell_layout';
    case 'home':
      return 'home';
    case 'savedViews':
      return 'saved_views';
    default:
      return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
