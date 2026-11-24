import type { BranchOption } from './menu';

/**
 * What a tab with no branch of its own does after sign-in (ADR-0022):
 * - `go` with a branch: one branch, or the one the default rule resolves (`isDefault`);
 * - `go` with `null`: no branch to name, so the API's default rule answers. That is a user with no
 *   branch (the no-branch screen) and a list that could not be read;
 * - `choose`: several branches and none is the default.
 */
export type BranchStep = { kind: 'go'; branchId: string | null } | { kind: 'choose' };

export function branchStep(branches: readonly BranchOption[] | undefined): BranchStep {
  if (!branches || branches.length === 0) {
    return { kind: 'go', branchId: null };
  }
  const [only] = branches;
  if (branches.length === 1 && only) {
    return { kind: 'go', branchId: only.id };
  }
  const preferred = branches.find((branch) => branch.isDefault);
  return preferred ? { kind: 'go', branchId: preferred.id } : { kind: 'choose' };
}
