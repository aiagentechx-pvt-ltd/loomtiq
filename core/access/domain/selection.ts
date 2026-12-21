import type { ResolvedScope, ScopeAssignment } from '@loomtiq/tenancy';

export interface AssignmentRow {
  id: string;
  level: 'branch' | 'company' | 'unit' | 'corporate';
  branchId: string | null;
  companyId: string | null;
  /** The org division, region zone, region or zone of a `unit` assignment. */
  unitId: string | null;
  roleId: string;
}

export interface ActiveFocus {
  level: 'branch' | 'company' | 'unit' | 'corporate' | null;
  branchId: string | null;
  companyId: string | null;
}

export interface Selection {
  changed: boolean;
  assignment: AssignmentRow | null;
  activeBranchId: string | null;
  roleId: string | null;
  focus: ActiveFocus;
}

const RANK: Record<AssignmentRow['level'], number> = {
  branch: 0,
  unit: 1,
  company: 2,
  corporate: 3,
};

export function toScopeAssignment(row: AssignmentRow): ScopeAssignment {
  switch (row.level) {
    case 'branch':
      if (!row.branchId) {
        throw new Error('Branch assignment is missing a branch.');
      }
      return { level: 'branch', branchId: row.branchId };
    case 'company':
      if (!row.companyId) {
        throw new Error('Company assignment is missing a company.');
      }
      return { level: 'company', companyId: row.companyId };
    case 'unit':
      if (!row.unitId) {
        throw new Error('Unit assignment is missing a unit.');
      }
      return { level: 'unit', unitId: row.unitId };
    case 'corporate':
      return { level: 'corporate' };
    default: {
      const unknown: never = row.level;
      throw new Error(`Unknown assignment level ${JSON.stringify(unknown)}.`);
    }
  }
}

export function listBranches(
  assignments: readonly AssignmentRow[],
  scopes: ReadonlyMap<string, ResolvedScope>,
): string[] {
  const ids = new Set<string>();
  for (const assignment of assignments) {
    for (const branchId of scopes.get(assignment.id)?.branchIds ?? []) {
      ids.add(branchId);
    }
  }
  return [...ids].sort();
}

/**
 * The branch the default rule resolves for a request with no branch header, or
 * null when it cannot: the last branch used, then the user's configured default, each only while
 * it is still authorised. On a first sign-in the stored "last used" is only the rule's own fallback
 * (the next authorised branch), not a choice, so it does not count.
 */
export function defaultBranchOf(
  authorised: readonly string[],
  input: { lastUsed: string | null; configured: string | null; firstSignIn: boolean },
): string | null {
  const last = input.firstSignIn ? null : input.lastUsed;
  for (const candidate of [last, input.configured]) {
    if (candidate && authorised.includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Branch beats unit beats company beats corporate when more than one grant covers the branch. */
export function winningAssignment(
  assignments: readonly AssignmentRow[],
  scopes: ReadonlyMap<string, ResolvedScope>,
  branchId: string,
): AssignmentRow | null {
  const matches = assignments.filter((assignment) =>
    (scopes.get(assignment.id)?.branchIds ?? []).includes(branchId),
  );
  matches.sort(
    (left, right) => RANK[left.level] - RANK[right.level] || left.id.localeCompare(right.id),
  );
  return matches[0] ?? null;
}

/**
 * The branch ids each winning assignment reaches, in the order the ids are given. An id no
 * assignment reaches is dropped.
 */
export function groupByWinningAssignment(
  assignments: readonly AssignmentRow[],
  scopes: ReadonlyMap<string, ResolvedScope>,
  ids: readonly string[],
): { assignment: AssignmentRow; branchIds: string[] }[] {
  const groups = new Map<string, { assignment: AssignmentRow; branchIds: string[] }>();
  for (const id of ids) {
    const winner = winningAssignment(assignments, scopes, id);
    if (!winner) {
      continue;
    }
    const group = groups.get(winner.id) ?? { assignment: winner, branchIds: [] };
    group.branchIds.push(id);
    groups.set(winner.id, group);
  }
  return [...groups.values()];
}

/**
 * Keeps the stored branch when the resolver still covers it.
 * Otherwise picks the user's default branch when it is in scope, then the first resolved branch, then corporate, then a company, then a unit
 * (an RO user whose unit has no branch today), then nothing.
 */
export function selectActive(
  current: ActiveFocus,
  assignments: readonly AssignmentRow[],
  scopes: ReadonlyMap<string, ResolvedScope>,
  preferred: string | null = null,
): Selection {
  const branches = listBranches(assignments, scopes);
  if (current.branchId && branches.includes(current.branchId)) {
    const winner = winningAssignment(assignments, scopes, current.branchId);
    if (winner) {
      return selection(current, winner, current.branchId);
    }
  }
  const first = preferred && branches.includes(preferred) ? preferred : branches[0];
  if (first) {
    const winner = winningAssignment(assignments, scopes, first);
    if (winner) {
      return selection(current, winner, first);
    }
  }
  const corporate = assignments.find((assignment) => assignment.level === 'corporate');
  if (corporate) {
    return selection(current, corporate, null);
  }
  const company = assignments.find((assignment) => assignment.level === 'company');
  if (company) {
    return selection(current, company, null);
  }
  const unit = assignments.find((assignment) => assignment.level === 'unit');
  if (unit) {
    return selection(current, unit, null);
  }
  const empty: ActiveFocus = { level: null, branchId: null, companyId: null };
  return {
    changed: !sameFocus(current, empty),
    assignment: null,
    activeBranchId: null,
    roleId: null,
    focus: empty,
  };
}

/**
 * The selection for a branch a request names. It never looks at the stored focus:
 * the branch is the request's own. Null when no assignment of the user reaches the branch, so a
 * branch of another tenant, an inactive branch and a branch outside the scope are all refused alike.
 */
export function selectRequested(
  current: ActiveFocus,
  assignments: readonly AssignmentRow[],
  scopes: ReadonlyMap<string, ResolvedScope>,
  branchId: string,
): Selection | null {
  if (!listBranches(assignments, scopes).includes(branchId)) {
    return null;
  }
  const winner = winningAssignment(assignments, scopes, branchId);
  return winner ? selection(current, winner, branchId) : null;
}

function selection(
  current: ActiveFocus,
  assignment: AssignmentRow,
  branchId: string | null,
): Selection {
  const focus = focusOf(assignment, branchId);
  return {
    changed: !sameFocus(current, focus),
    assignment,
    activeBranchId: branchId,
    roleId: assignment.roleId,
    focus,
  };
}

export function focusOf(assignment: AssignmentRow, branchId: string | null): ActiveFocus {
  switch (assignment.level) {
    case 'branch':
      return { level: 'branch', branchId: assignment.branchId, companyId: null };
    case 'company':
      return { level: 'company', branchId, companyId: assignment.companyId };
    case 'unit':
      return { level: 'unit', branchId, companyId: null };
    case 'corporate':
      return { level: 'corporate', branchId, companyId: null };
    default: {
      const unknown: never = assignment.level;
      throw new Error(`Unknown assignment level ${JSON.stringify(unknown)}.`);
    }
  }
}

function sameFocus(left: ActiveFocus, right: ActiveFocus): boolean {
  return (
    left.level === right.level &&
    left.branchId === right.branchId &&
    left.companyId === right.companyId
  );
}
