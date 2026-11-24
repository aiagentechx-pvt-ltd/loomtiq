import { describe, expect, it } from 'vitest';
import { branchStep } from './branch-step';
import type { BranchOption } from './menu';

const branch = (id: string, isDefault = false): BranchOption => ({
  id,
  code: id,
  name: `Branch ${id}`,
  isDefault,
  division: null,
});

describe('branchStep', () => {
  it('goes in with the only branch', () => {
    expect(branchStep([branch('a')])).toEqual({ kind: 'go', branchId: 'a' });
  });

  it('goes in with the default when there are several', () => {
    expect(branchStep([branch('a'), branch('b', true)])).toEqual({ kind: 'go', branchId: 'b' });
  });

  it('asks when there are several and none is the default', () => {
    expect(branchStep([branch('a'), branch('b')])).toEqual({ kind: 'choose' });
  });

  it('leaves the choice to the API for a user with no branch, or when the list did not load', () => {
    expect(branchStep([])).toEqual({ kind: 'go', branchId: null });
    expect(branchStep(undefined)).toEqual({ kind: 'go', branchId: null });
  });
});
