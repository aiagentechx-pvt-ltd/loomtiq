import type { MenuGrant, PermissionCatalogue } from '@loomtiq/auth';
import type { SupplierIdentity } from './suppliers';
import { moduleAllowed } from './module-plan';
import type { ResolvedScope, ScopeAssignment, VerifiedAuthContext } from '@loomtiq/tenancy';

export interface AccessPrincipal {
  tenantId: string;
  userId: string;
  /** The employee code. */
  loginId: string;
  displayName: string;
  auth: VerifiedAuthContext | null;
  scope: ResolvedScope | null;
  permissions: ReadonlySet<string>;
  branches: readonly string[];
  activeBranchId: string | null;
  accessExpiresAt: Date | null;
  /** The browser session behind this request. Null for a request that carries a bearer token instead. */
  sessionId?: string | null;
  /** The plan features that cover the modules this user could reach, read on this request. */
  features: ReadonlySet<string>;
  /** The supplier of a supplier user, else null. */
  party: SupplierIdentity | null;
}

export interface MenuResponse {
  user: {
    id: string;
    loginId: string;
    displayName: string;
    tenantId: string;
    party: SupplierIdentity | null;
  };
  activeBranchId: string | null;
  assignment: ScopeAssignment | null;
  branches: readonly string[];
  menus: readonly MenuGrant[];
  /** The scoring methods the host's standards use, which decide the limits pages. Left out for a supplier user. */
  scoringMethods?: readonly string[];
  accessExpiresAt: string | null;
}

/**
 * A supplier user sees only the menus that hold one of `portalKeys` (none when the host passed none),
 * whatever else its role holds. A staff menu is unchanged.
 */
export function toMenu(
  principal: AccessPrincipal,
  catalogue: PermissionCatalogue,
  portalKeys: readonly string[] = [],
): MenuResponse {
  return {
    user: {
      id: principal.userId,
      loginId: principal.loginId,
      displayName: principal.displayName,
      tenantId: principal.tenantId,
      party: principal.party,
    },
    activeBranchId: principal.activeBranchId,
    assignment: principal.auth?.assignment ?? null,
    branches: principal.branches,
    // A module outside the plan is hidden here and refused by the guard (ADR-0020 layer 2).
    menus: catalogue
      .menus(principal.permissions)
      .filter((menu) => moduleAllowed(menu.module, principal.features))
      .filter((menu) => !principal.party || holdsPortalKey(menu, portalKeys)),
    accessExpiresAt: principal.accessExpiresAt?.toISOString() ?? null,
  };
}

function holdsPortalKey(menu: MenuGrant, portalKeys: readonly string[]): boolean {
  return menu.actions.some((action) =>
    portalKeys.includes(`${menu.module}.${menu.menu}.${action}`),
  );
}
