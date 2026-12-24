import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ReadCaller, SettingsDeps } from '@loomtiq/settings';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage, type WriteCaller } from '@loomtiq/write';

export interface SettingsHost {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly settings: SettingsDeps;
}

export interface SettingsRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

function signedIn(request: SettingsRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}

export function readerOf(host: SettingsHost, request: SettingsRequest): ReadCaller {
  return { db: host.db, auth: signedIn(request).auth, resolver: host.resolver };
}

export async function writerOf(host: SettingsHost, request: SettingsRequest): Promise<WriteCaller> {
  const { auth, loginId, permissions } = signedIn(request);
  return {
    db: host.db,
    catalogue: host.catalogue,
    resolver: host.resolver,
    auth,
    granted: permissions,
    scope: await host.resolver.resolve(auth),
    actor: { type: 'user', id: auth.userId, label: loginId },
  };
}
