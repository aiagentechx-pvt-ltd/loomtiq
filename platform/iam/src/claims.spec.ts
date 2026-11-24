import { singleTenantId, tenantClaims, TenantMembershipError } from './claims.js';

describe('tenant claims', () => {
  it('returns only tenant_id', () => {
    expect(tenantClaims('org-1')).toEqual({ tenant_id: 'org-1' });
    expect(Object.keys(tenantClaims('org-1'))).toEqual(['tenant_id']);
  });

  it('requires exactly one organisation', () => {
    expect(singleTenantId(['org-1'])).toBe('org-1');
    expect(() => singleTenantId([])).toThrow(TenantMembershipError);
    expect(() => singleTenantId(['org-1', 'org-2'])).toThrow(/found 2/);
  });
});
