import { pendingOrgScopeResolver } from '../domain/resolver';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';
const branchId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e33';
const companyId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e44';

describe('pending org scope resolver', () => {
  it('resolves a branch grant to that branch and does not invent a company', async () => {
    await expect(
      pendingOrgScopeResolver.resolve({
        tenantId,
        userId,
        assignment: { level: 'branch', branchId },
      }),
    ).resolves.toEqual({ branchIds: [branchId], companyIds: [] });
  });

  it('cannot expand a company or corporate without org.branch', async () => {
    await expect(
      pendingOrgScopeResolver.resolve({
        tenantId,
        userId,
        assignment: { level: 'company', companyId },
      }),
    ).resolves.toEqual({ branchIds: [], companyIds: [companyId] });
    await expect(
      pendingOrgScopeResolver.resolve({
        tenantId,
        userId,
        assignment: { level: 'corporate' },
      }),
    ).resolves.toEqual({ branchIds: [], companyIds: [] });
  });
});
