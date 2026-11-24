import type { MenuGrant, PermissionCatalogue } from '@loomtiq/auth';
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
}

export interface MenuResponse {
  user: { id: string; loginId: string; displayName: string; tenantId: string };
  activeBranchId: string | null;
  assignment: ScopeAssignment | null;
  branches: readonly string[];
  menus: readonly MenuGrant[];
  accessExpiresAt: string | null;
}

export function toMenu(principal: AccessPrincipal, catalogue: PermissionCatalogue): MenuResponse {
  return {
    user: {
      id: principal.userId,
      loginId: principal.loginId,
      displayName: principal.displayName,
      tenantId: principal.tenantId,
    },
    activeBranchId: principal.activeBranchId,
    assignment: principal.auth?.assignment ?? null,
    branches: principal.branches,
    // A module outside the plan is hidden here and refused by the guard (ADR-0020 layer 2).
    menus: catalogue
      .menus(principal.permissions)
      .filter((menu) => moduleAllowed(menu.module, principal.features)),
    accessExpiresAt: principal.accessExpiresAt?.toISOString() ?? null,
  };
}
