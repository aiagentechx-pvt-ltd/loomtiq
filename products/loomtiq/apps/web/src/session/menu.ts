import type { AuthorisedBranch } from '@loomtiq/contracts';
import type { CommandOwner } from '@loomtiq/ui/shell';

/** Same lead as the api. The web bundle does not import `@loomtiq/auth`. */
export const REFRESH_LEAD_MS = 120_000;

export interface MenuGrant {
  module: string;
  menu: string;
  /** Where the screen sits under its module. Absent from an older api. */
  group?: 'master' | 'transaction' | 'report' | 'setup';
  actions: readonly string[];
}

export type ScopeAssignment =
  | { level: 'branch'; branchId: string }
  | { level: 'company'; companyId: string }
  /** A regional (RO) user: every active branch under a division, region zone, region or zone. */
  | { level: 'unit'; unitId: string }
  | { level: 'corporate' };

/** `GET /master-data/organisation/branch-labels`: a branch in the user's scope, by name. */
export interface BranchLabel {
  id: string;
  code: string;
  name: string;
  companyName: string;
}

/** `GET /auth/branches`: a branch the user may work in. */
export type BranchOption = AuthorisedBranch;

/** `GET /auth/menu`, read for the tab's branch. */
export interface MenuResponse {
  /** `displayName` is absent from an older api. */
  user: {
    id: string;
    loginId: string;
    displayName?: string;
    tenantId: string;
    /** The supplier a portal user belongs to; null for staff. Absent from an older api. */
    party?: { id: string; code: string; name: string } | null;
  };
  activeBranchId: string | null;
  assignment: ScopeAssignment | null;
  branches: readonly string[];
  menus: readonly MenuGrant[];
  /** The scoring methods the loaded standards use. Absent from an older api and for a supplier user. */
  scoringMethods?: readonly string[];
  accessExpiresAt: string | null;
  /** Filled from the organisation label. Absent until that read returns. */
  organisationName?: string | null;
  /** Filled from the branch labels. Absent until that read returns, or when it fails. */
  branchLabels?: readonly BranchLabel[];
  /** Filled from `GET /auth/branches`. Absent until that read returns, or when it fails. */
  branchOptions?: readonly BranchOption[];
}

export function refreshDelay(accessExpiresAt: string | null, now: number): number | null {
  if (!accessExpiresAt) {
    return null;
  }
  return Math.max(new Date(accessExpiresAt).getTime() - REFRESH_LEAD_MS - now, 0);
}

/** The setup screens a new customer needs before any branch exists: organisation, companies, branches. */
const SETUP_MENUS = new Set(['organisation', 'company', 'branch']);

/**
 * Whether this person can create the first company or branch. Such a person reaches the shell
 * with no branch and an empty working context, instead of the no-branch page.
 */
export function canSetUpOrganisation(menu: MenuResponse): boolean {
  return menu.menus.some(
    (entry) =>
      entry.module === 'master-data' &&
      SETUP_MENUS.has(entry.menu) &&
      entry.actions.includes('save'),
  );
}

export function scopeKey(menu: MenuResponse): string {
  return `${menu.assignment?.level ?? 'none'}:${menu.activeBranchId ?? 'none'}`;
}

/** Whose commands the screens send. A supplier user works in no branch, so theirs name none. */
export function commandOwnerOf(menu: MenuResponse): CommandOwner {
  return {
    tenantId: menu.user.tenantId,
    personId: menu.user.id,
    branchId: menu.activeBranchId,
  };
}
