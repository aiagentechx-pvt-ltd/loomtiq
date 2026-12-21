import type { ResolvedScope } from '@loomtiq/tenancy';
import {
  groupByWinningAssignment,
  listBranches,
  selectActive,
  selectRequested,
  winningAssignment,
  type AssignmentRow,
} from '../domain/selection';

const branchA = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e31';
const branchB = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e32';
const companyId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e44';
const roleBranch = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e51';
const roleCompany = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e52';
const roleHead = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e53';

const branchGrant: AssignmentRow = {
  id: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e61',
  level: 'branch',
  branchId: branchA,
  companyId: null,
  unitId: null,
  roleId: roleBranch,
};
const companyGrant: AssignmentRow = {
  id: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e62',
  level: 'company',
  branchId: null,
  companyId,
  unitId: null,
  roleId: roleCompany,
};
const headGrant: AssignmentRow = {
  id: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e63',
  level: 'corporate',
  branchId: null,
  companyId: null,
  unitId: null,
  roleId: roleHead,
};

const regionId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e70';
const roleRegion = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e54';
const regionGrant: AssignmentRow = {
  id: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e64',
  level: 'unit',
  branchId: null,
  companyId: null,
  unitId: regionId,
  roleId: roleRegion,
};

const scopes = new Map<string, ResolvedScope>([
  [branchGrant.id, { branchIds: [branchA], companyIds: [companyId] }],
  [companyGrant.id, { branchIds: [branchA, branchB], companyIds: [companyId] }],
  [headGrant.id, { branchIds: [branchA, branchB], companyIds: [companyId] }],
  [regionGrant.id, { branchIds: [branchA, branchB], companyIds: [companyId] }],
]);

describe('active scope selection', () => {
  it('ranks a regional grant between the branch and the company', () => {
    const winner = winningAssignment([headGrant, companyGrant, regionGrant], scopes, branchA);
    expect(winner?.roleId).toBe(roleRegion);
    const own = winningAssignment([regionGrant, branchGrant], scopes, branchA);
    expect(own?.roleId).toBe(roleBranch);
  });

  it('focuses a regional user on the unit level and keeps the branch', () => {
    const selected = selectActive(
      { level: null, branchId: null, companyId: null },
      [regionGrant],
      scopes,
    );
    expect(selected.focus).toEqual({ level: 'unit', branchId: branchA, companyId: null });
    expect(selected.roleId).toBe(roleRegion);
  });

  it('keeps a regional assignment that covers no branch today', () => {
    const selected = selectActive(
      { level: null, branchId: null, companyId: null },
      [regionGrant],
      new Map([[regionGrant.id, { branchIds: [], companyIds: [] }]]),
    );
    expect(selected.focus).toEqual({ level: 'unit', branchId: null, companyId: null });
  });

  it('prefers the branch grant over the company and corporate', () => {
    const winner = winningAssignment([headGrant, companyGrant, branchGrant], scopes, branchA);
    expect(winner?.roleId).toBe(roleBranch);
    const other = winningAssignment([headGrant, companyGrant, branchGrant], scopes, branchB);
    expect(other?.roleId).toBe(roleCompany);
  });

  it('keeps the stored branch when the resolver still covers it', () => {
    const selected = selectActive(
      { level: 'company', branchId: branchB, companyId },
      [branchGrant, companyGrant],
      scopes,
    );
    expect(selected.changed).toBe(false);
    expect(selected.activeBranchId).toBe(branchB);
    expect(selected.roleId).toBe(roleCompany);
  });

  it('picks the first branch when nothing is stored', () => {
    const selected = selectActive(
      { level: null, branchId: null, companyId: null },
      [companyGrant],
      scopes,
    );
    expect(selected.activeBranchId).toBe(branchA);
    expect(selected.focus).toEqual({ level: 'company', branchId: branchA, companyId });
    expect(listBranches([companyGrant], scopes)).toEqual([branchA, branchB]);
  });

  it('keeps corporate when the resolver has no branches yet', () => {
    const empty = new Map<string, ResolvedScope>([
      [headGrant.id, { branchIds: [], companyIds: [] }],
    ]);
    const selected = selectActive(
      { level: null, branchId: null, companyId: null },
      [headGrant],
      empty,
    );
    expect(selected.focus.level).toBe('corporate');
    expect(selected.activeBranchId).toBeNull();
  });
});

describe('default branch rule (base-structure-plan 2.5.2)', () => {
  const none = { level: null, branchId: null, companyId: null } as const;

  it('1. uses the last branch used before the configured default', () => {
    const selected = selectActive(
      { level: 'company', branchId: branchB, companyId },
      [companyGrant],
      scopes,
      branchA,
    );
    expect(selected.activeBranchId).toBe(branchB);
  });

  it('2. uses the configured default when nothing was used last', () => {
    const selected = selectActive(none, [companyGrant], scopes, branchB);
    expect(selected.activeBranchId).toBe(branchB);
  });

  it('2. falls past a configured default that is no longer in scope', () => {
    const outside = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e99';
    expect(selectActive(none, [companyGrant], scopes, outside).activeBranchId).toBe(branchA);
  });

  it('2. falls past a last branch that has left the scope, to the configured default', () => {
    const gone = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e98';
    const selected = selectActive(
      { level: 'company', branchId: gone, companyId },
      [companyGrant],
      scopes,
      branchB,
    );
    expect(selected.activeBranchId).toBe(branchB);
  });

  it('3. takes the next authorised branch when there is neither', () => {
    expect(selectActive(none, [companyGrant], scopes, null).activeBranchId).toBe(branchA);
  });

  it('4. leaves no branch when none is authorised', () => {
    const selected = selectActive(none, [], new Map(), null);
    expect(selected.activeBranchId).toBeNull();
    expect(selected.assignment).toBeNull();
  });
});

describe('a branch named by the request', () => {
  const stored = { level: 'company', branchId: branchA, companyId } as const;

  it('takes that branch whatever is stored', () => {
    const selected = selectRequested(stored, [companyGrant], scopes, branchB);
    expect(selected?.activeBranchId).toBe(branchB);
    expect(selected?.changed).toBe(true);
    expect(selected?.roleId).toBe(roleCompany);
  });

  it('picks the assignment that wins for that branch', () => {
    const grants = [branchGrant, companyGrant];
    expect(selectRequested(stored, grants, scopes, branchA)?.roleId).toBe(roleBranch);
    expect(selectRequested(stored, grants, scopes, branchB)?.roleId).toBe(roleCompany);
  });

  it('reports no change when it is the stored branch', () => {
    expect(selectRequested(stored, [companyGrant], scopes, branchA)?.changed).toBe(false);
  });

  it('refuses a branch outside every assignment', () => {
    expect(selectRequested(stored, [branchGrant], scopes, branchB)).toBeNull();
    expect(selectRequested(stored, [], new Map(), branchA)).toBeNull();
  });
});

describe('PERF-F02 branches grouped by the assignment that wins them', () => {
  it('groups the branches each winner reaches, branch level first', () => {
    const grants = [branchGrant, companyGrant];
    expect(groupByWinningAssignment(grants, scopes, [branchA, branchB])).toEqual([
      { assignment: branchGrant, branchIds: [branchA] },
      { assignment: companyGrant, branchIds: [branchB] },
    ]);
  });

  it('keeps branches of one winner together, in the order given', () => {
    expect(groupByWinningAssignment([headGrant], scopes, [branchB, branchA])).toEqual([
      { assignment: headGrant, branchIds: [branchB, branchA] },
    ]);
  });

  it('gives a branch two company assignments reach to the one winningAssignment picks', () => {
    const otherCompany = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e45';
    const otherGrant: AssignmentRow = {
      ...companyGrant,
      id: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e65',
      companyId: otherCompany,
    };
    const overlap = new Map<string, ResolvedScope>([
      [companyGrant.id, { branchIds: [branchA, branchB], companyIds: [companyId] }],
      [otherGrant.id, { branchIds: [branchB], companyIds: [otherCompany] }],
    ]);
    // Equal rank: the lower assignment id wins, whatever the order given.
    expect(winningAssignment([otherGrant, companyGrant], overlap, branchB)).toBe(companyGrant);
    expect(
      groupByWinningAssignment([otherGrant, companyGrant], overlap, [branchA, branchB]),
    ).toEqual([{ assignment: companyGrant, branchIds: [branchA, branchB] }]);
  });

  it('drops a branch no assignment reaches', () => {
    expect(groupByWinningAssignment([branchGrant], scopes, [branchA, branchB])).toEqual([
      { assignment: branchGrant, branchIds: [branchA] },
    ]);
    expect(groupByWinningAssignment([], new Map(), [branchA])).toEqual([]);
  });
});
