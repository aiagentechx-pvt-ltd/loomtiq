import { countingResolver } from '@loomtiq/testing';
import type { ResolvedScope, VerifiedAuthContext } from '@loomtiq/tenancy';
import { requestScopedResolver, runWithRequestScope } from './request-scope';

const TENANT_ID = '0192f3a0-0000-7000-8000-000000000001';
const USER_ID = '0192f3a0-0000-7000-8000-000000000002';
const BRANCH_A = '0192f3a0-0000-7000-8000-0000000000a1';
const BRANCH_B = '0192f3a0-0000-7000-8000-0000000000b1';
const COMPANY_A = '0192f3a0-0000-7000-8000-0000000000c1';

const resolvedScope: ResolvedScope = { branchIds: [BRANCH_A], companyIds: [COMPANY_A] };

function authAt(branchId: string): VerifiedAuthContext {
  return { tenantId: TENANT_ID, userId: USER_ID, assignment: { level: 'branch', branchId } };
}

function countedResolver() {
  return countingResolver({ resolve: () => Promise.resolve(resolvedScope) });
}

describe('PERF-T04 TC1 the request scope reads each scope once', () => {
  const cases: {
    name: string;
    asks: VerifiedAuthContext[];
    insideRequest: boolean;
    concurrent?: true;
    reads: number;
  }[] = [
    {
      name: 'the same key twice in one request reads once',
      asks: [authAt(BRANCH_A), authAt(BRANCH_A)],
      insideRequest: true,
      reads: 1,
    },
    {
      name: 'a different assignment reads again',
      asks: [authAt(BRANCH_A), authAt(BRANCH_B)],
      insideRequest: true,
      reads: 2,
    },
    {
      name: 'a different user reads again',
      asks: [authAt(BRANCH_A), { ...authAt(BRANCH_A), userId: BRANCH_B }],
      insideRequest: true,
      reads: 2,
    },
    {
      name: 'a different assignment level with the same id reads again',
      asks: [
        authAt(BRANCH_A),
        { ...authAt(BRANCH_A), assignment: { level: 'company', companyId: BRANCH_A } },
      ],
      insideRequest: true,
      reads: 2,
    },
    {
      name: 'two asks at the same time in one request read once',
      asks: [authAt(BRANCH_A), authAt(BRANCH_A)],
      insideRequest: true,
      concurrent: true,
      reads: 1,
    },
    {
      name: 'outside a request every ask reads',
      asks: [authAt(BRANCH_A), authAt(BRANCH_A)],
      insideRequest: false,
      reads: 2,
    },
  ];

  it.each(cases)('$name', async ({ asks, insideRequest, concurrent, reads }) => {
    const counting = countedResolver();
    const scoped = requestScopedResolver(counting.resolver);
    const ask = async () => {
      if (concurrent) {
        await Promise.all(asks.map((auth) => scoped.resolve(auth)));
        return;
      }
      for (const auth of asks) {
        await scoped.resolve(auth);
      }
    };
    await (insideRequest ? runWithRequestScope(ask) : ask());
    expect(counting.calls()).toBe(reads);
  });

  it('PERF-T04 TC1 two requests at the same time never share a read', async () => {
    const counting = countedResolver();
    const scoped = requestScopedResolver(counting.resolver);
    const request = () =>
      runWithRequestScope(async () => {
        await scoped.resolve(authAt(BRANCH_A));
        await Promise.resolve();
        await scoped.resolve(authAt(BRANCH_A));
      });
    await Promise.all([request(), request()]);
    expect(counting.calls()).toBe(2);
  });

  it('PERF-T04 TC1 a failed read is tried again on the next ask', async () => {
    const counting = countingResolver({
      resolve: () =>
        counting.calls() === 1
          ? Promise.reject(new Error('database down'))
          : Promise.resolve(resolvedScope),
    });
    const scoped = requestScopedResolver(counting.resolver);
    await runWithRequestScope(async () => {
      await expect(scoped.resolve(authAt(BRANCH_A))).rejects.toThrow('database down');
      await expect(scoped.resolve(authAt(BRANCH_A))).resolves.toBe(resolvedScope);
    });
    expect(counting.calls()).toBe(2);
  });
});
