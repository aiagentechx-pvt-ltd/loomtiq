import type { AppDatabase } from '@loomtiq/db';
import {
  requireScopedRow,
  ScopedRecordNotFoundError,
  verifiedAuthOnly,
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '../src';

const TENANT = '018f5e3a-7b2c-7d4e-8f01-23456789abcd';
const USER = '018f5e3a-7b2c-7d4e-8f02-23456789abcd';
const BRANCH = '018f5e3a-7b2c-7d4e-8f03-23456789abcd';
const OTHER = '018f5e3a-7b2c-7d4e-8f04-23456789abcd';

function branchAuth(): VerifiedAuthContext {
  return {
    tenantId: TENANT,
    userId: USER,
    assignment: { level: 'branch', branchId: BRANCH },
  };
}

describe('verified auth', () => {
  it('drops request tenant, company, branch, and user values', () => {
    const auth = branchAuth();
    const verified = verifiedAuthOnly(auth, {
      tenantId: OTHER,
      tenant_id: OTHER,
      companyId: OTHER,
      companyIds: [OTHER],
      branchId: OTHER,
      branchIds: [OTHER],
      userId: OTHER,
    });
    expect(verified).toEqual(auth);
    expect(verified).not.toBe(auth);
    expect(verified.assignment).not.toBe(auth.assignment);
  });

  it('resolves from the verified assignment and does not open a transaction for a bad id', async () => {
    let called = false;
    const resolver: ScopeResolver = {
      async resolve() {
        called = true;
        return { branchIds: [], companyIds: [] };
      },
    };
    const auth = branchAuth();
    auth.assignment = { level: 'branch', branchId: 'from-the-request' };
    await expect(
      withScopedTransaction({} as AppDatabase, auth, resolver, async () => 'ran', {
        tenantId: OTHER,
        branchId: BRANCH,
      }),
    ).rejects.toThrow(/branchId must be a UUID/);
    expect(called).toBe(false);
  });

  it('rejects resolver output that is not a UUID before the transaction starts', async () => {
    const resolver: ScopeResolver = {
      async resolve(auth) {
        expect(auth).toEqual(branchAuth());
        return { branchIds: ['not-a-uuid'], companyIds: [] };
      },
    };
    await expect(
      withScopedTransaction({} as AppDatabase, branchAuth(), resolver, async () => 'ran'),
    ).rejects.toThrow(/branchId must be a UUID/);
  });
});

describe('requireScopedRow', () => {
  it('returns the row or throws not-found', () => {
    expect(requireScopedRow({ id: 'row' })).toEqual({ id: 'row' });
    expect(() => requireScopedRow(undefined)).toThrow(ScopedRecordNotFoundError);
    expect(() => requireScopedRow(null)).toThrow(ScopedRecordNotFoundError);
    try {
      requireScopedRow(undefined);
    } catch (error) {
      expect(error).toMatchObject({ code: 'not_found', name: 'ScopedRecordNotFoundError' });
    }
  });
});
