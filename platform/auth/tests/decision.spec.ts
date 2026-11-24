import { PermissionCatalogue } from '../src/catalogue';
import { assertAssignmentInScope, assertPermission } from '../src/decision';
import { AuthError, AuthErrorCode } from '../src/errors';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';
const branchId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e33';

const catalogue = new PermissionCatalogue();
catalogue.register([
  { module: 'master-data', menu: 'organisation', action: 'view', label: 'View organisation' },
]);

const auth: VerifiedAuthContext = {
  tenantId,
  userId,
  assignment: { level: 'branch', branchId },
};

describe('assertPermission', () => {
  it('allows a granted permission inside the resolved branch', () => {
    expect(() =>
      assertPermission({
        catalogue,
        granted: new Set(['master-data.organisation.view']),
        permission: 'master-data.organisation.view',
        auth,
        scope: { branchIds: [branchId], companyIds: [] },
      }),
    ).not.toThrow();
  });

  it('returns AUTH-005 when the role lacks the permission', () => {
    expect(() =>
      assertPermission({
        catalogue,
        granted: new Set(),
        permission: 'master-data.organisation.view',
        auth,
        scope: { branchIds: [branchId], companyIds: [] },
      }),
    ).toThrow(AuthError);
    try {
      assertPermission({
        catalogue,
        granted: new Set(),
        permission: 'master-data.organisation.view',
        auth,
        scope: { branchIds: [branchId], companyIds: [] },
      });
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).code).toBe(AuthErrorCode.missingPermission);
      expect((error as AuthError).status).toBe(403);
    }
  });

  it('returns AUTH-006 when the resolver did not include the branch', () => {
    try {
      assertPermission({
        catalogue,
        granted: new Set(['master-data.organisation.view']),
        permission: 'master-data.organisation.view',
        auth,
        scope: { branchIds: [], companyIds: [] },
      });
      expect.unreachable();
    } catch (error) {
      expect((error as AuthError).code).toBe(AuthErrorCode.outsideScope);
    }
  });
});

describe('assertAssignmentInScope for a unit (RO) assignment', () => {
  const unitAuth: VerifiedAuthContext = {
    tenantId,
    userId,
    assignment: { level: 'unit', unitId: '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e44' },
  };

  it('allows a unit that resolved to at least one branch', () => {
    expect(() =>
      assertAssignmentInScope(unitAuth, { branchIds: [branchId], companyIds: [] }),
    ).not.toThrow();
  });

  it('allows a unit with no branch today, so its user gets an empty scope rather than AUTH-006', () => {
    expect(() =>
      assertAssignmentInScope(unitAuth, { branchIds: [], companyIds: [] }),
    ).not.toThrow();
  });
});
