import type { AppDatabase } from '@loomtiq/db';
import type { ScopeAssignment, ScopeResolver } from '@loomtiq/tenancy';
import { listBranches } from '../application/branch';
import { listCompanies, readCompanyByCode, readCompanyWhereUsed } from '../application/company';
import type { OrgCaller } from '../application/records';

const tenantId = '018f0000-0000-7000-8000-000000000001';
const userId = '018f0000-0000-7000-8000-000000000002';
const unitId = '018f0000-0000-7000-8000-0000000000c1';
const branchId = '018f0000-0000-7000-8000-0000000000a1';

/** The guards refuse before any read, so the database and resolver are never reached. */
function callerWith(assignment: ScopeAssignment): OrgCaller {
  const unreachable = (): never => {
    throw new Error('the guard should refuse before any read');
  };
  return {
    db: new Proxy({}, { get: unreachable }) as AppDatabase,
    resolver: { resolve: unreachable } as ScopeResolver,
    auth: { tenantId, userId, assignment },
  };
}

/** A level the code does not know yet, as a later release might add. */
const futureLevel = { level: 'territory', territoryId: unitId } as unknown as ScopeAssignment;

describe('company view guard (allow-list: corporate and company)', () => {
  const refused: [string, ScopeAssignment][] = [
    ['branch', { level: 'branch', branchId }],
    ['unit (RO)', { level: 'unit', unitId }],
    ['an unknown level', futureLevel],
  ];

  it.each(refused)(
    'refuses %s the company list, detail and where-used',
    async (_name, assignment) => {
      const caller = callerWith(assignment);
      await expect(listCompanies(caller, {})).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(readCompanyByCode(caller, 'ANY')).rejects.toMatchObject({ code: 'AUTH-005' });
      await expect(readCompanyWhereUsed(caller, 'ANY')).rejects.toMatchObject({ code: 'AUTH-005' });
    },
  );
});

describe('branch list company choice', () => {
  it('refuses an unknown level instead of listing by session ids', async () => {
    await expect(listBranches(callerWith(futureLevel), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });
});
