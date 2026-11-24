import { scopeFromOrg } from '../domain/scope';

const companyA = '018f0000-0000-7000-8000-00000000000a';
const companyB = '018f0000-0000-7000-8000-00000000000b';
const branchA1 = '018f0000-0000-7000-8000-0000000000a1';
const branchA2 = '018f0000-0000-7000-8000-0000000000a2';
const branchB = '018f0000-0000-7000-8000-00000000000b';
const tenantId = '018f0000-0000-7000-8000-000000000001';
const userId = '018f0000-0000-7000-8000-000000000002';

const rows = {
  companies: [{ id: companyB }, { id: companyA }],
  branches: [
    { id: branchA2, companyId: companyA },
    { id: branchB, companyId: companyB },
    { id: branchA1, companyId: companyA },
  ],
};

describe('scopeFromOrg', () => {
  it('maps a branch user to that branch and its current company', () => {
    expect(
      scopeFromOrg({ tenantId, userId, assignment: { level: 'branch', branchId: branchA1 } }, rows),
    ).toEqual({ branchIds: [branchA1], companyIds: [companyA] });
  });

  it('maps a company user to every branch of that company', () => {
    expect(
      scopeFromOrg(
        { tenantId, userId, assignment: { level: 'company', companyId: companyA } },
        rows,
      ),
    ).toEqual({ branchIds: [branchA1, branchA2].sort(), companyIds: [companyA] });
  });

  it('maps corporate to every branch and every company', () => {
    expect(scopeFromOrg({ tenantId, userId, assignment: { level: 'corporate' } }, rows)).toEqual({
      branchIds: [branchA1, branchA2, branchB].sort(),
      companyIds: [companyA, companyB].sort(),
    });
  });

  it('maps a unit user to the branches under it and its own company only', () => {
    expect(
      scopeFromOrg(
        {
          tenantId,
          userId,
          assignment: { level: 'unit', unitId: '018f0000-0000-7000-8000-0000000000c1' },
        },
        { ...rows, unitBranchIds: [branchA1, branchA2], unitCompanyId: companyA },
      ),
    ).toEqual({ branchIds: [branchA1, branchA2].sort(), companyIds: [companyA] });
  });

  it("drops a branch under the unit that now belongs to another company, and that company's rows", () => {
    // The branch moved to company B, but the hierarchy still lists it under the unit of company A.
    expect(
      scopeFromOrg(
        {
          tenantId,
          userId,
          assignment: { level: 'unit', unitId: '018f0000-0000-7000-8000-0000000000c1' },
        },
        { ...rows, unitBranchIds: [branchB, branchA1], unitCompanyId: companyA },
      ),
    ).toEqual({ branchIds: [branchA1], companyIds: [companyA] });
  });

  it('gives a unit without a company, or with one outside the tenant rows, nothing', () => {
    const assignment = { level: 'unit', unitId: '018f0000-0000-7000-8000-0000000000c1' } as const;
    const unitBranchIds = [branchA1];
    for (const unitCompanyId of [null, undefined, '018f0000-0000-7000-8000-0000000000ff']) {
      expect(
        scopeFromOrg({ tenantId, userId, assignment }, { ...rows, unitBranchIds, unitCompanyId }),
      ).toEqual({ branchIds: [], companyIds: [] });
    }
  });

  it('gives a unit user with no branches today nothing, never corporate', () => {
    const assignment = { level: 'unit', unitId: '018f0000-0000-7000-8000-0000000000c1' } as const;
    expect(scopeFromOrg({ tenantId, userId, assignment }, rows)).toEqual({
      branchIds: [],
      companyIds: [],
    });
    expect(scopeFromOrg({ tenantId, userId, assignment }, { ...rows, unitBranchIds: [] })).toEqual({
      branchIds: [],
      companyIds: [],
    });
  });

  it('ignores a unit branch that is not in the tenant rows', () => {
    const outsider = '018f0000-0000-7000-8000-0000000000ee';
    expect(
      scopeFromOrg(
        {
          tenantId,
          userId,
          assignment: { level: 'unit', unitId: '018f0000-0000-7000-8000-0000000000c1' },
        },
        { ...rows, unitBranchIds: [outsider, branchA1], unitCompanyId: companyA },
      ),
    ).toEqual({ branchIds: [branchA1], companyIds: [companyA] });
  });

  it('returns empty sets when the assignment is not in the tenant rows', () => {
    const missing = '018f0000-0000-7000-8000-0000000000ff';
    expect(
      scopeFromOrg({ tenantId, userId, assignment: { level: 'branch', branchId: missing } }, rows),
    ).toEqual({ branchIds: [], companyIds: [] });
    expect(
      scopeFromOrg(
        { tenantId, userId, assignment: { level: 'company', companyId: missing } },
        rows,
      ),
    ).toEqual({ branchIds: [], companyIds: [] });
  });
});
