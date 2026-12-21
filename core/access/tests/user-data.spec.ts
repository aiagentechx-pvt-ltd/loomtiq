import type { UserKind } from '@loomtiq/contracts';
import { toUserData } from '../application/admin';
import type { UserRecord } from '../infra/repository';

const USER_ID = '0191a0a0-0000-7000-8000-0000000000a1';

function userOfKind(userKind: UserKind): UserRecord {
  return {
    id: USER_ID,
    tenantId: '0191a0a0-0000-7000-8000-0000000000b1',
    employeeCode: 'EMP-0001',
    email: null,
    displayName: 'Asha Rao',
    active: true,
    version: 1,
    updatedAt: new Date('2026-12-18T09:00:00.000Z'),
    updatedBy: USER_ID,
    focus: { level: 'corporate', branchId: null, companyId: null },
    defaultBranchId: null,
    lastSignInAt: null,
    previousSignInAt: null,
    lastBranchId: null,
    lastBranchCode: null,
    lastBranchName: null,
    lastBranchAt: null,
    userKind,
    partyId: userKind === 'supplier' ? '0191a0a0-0000-7000-8000-0000000000c1' : null,
  };
}

describe('#660 user data kind', () => {
  it('#660 TC2 reports a supplier user as supplier', () => {
    expect(toUserData(userOfKind('supplier'), [], null).userKind).toBe('supplier');
  });

  it('#660 TC2 reports a staff user as staff', () => {
    expect(toUserData(userOfKind('staff'), [], null).userKind).toBe('staff');
  });
});
