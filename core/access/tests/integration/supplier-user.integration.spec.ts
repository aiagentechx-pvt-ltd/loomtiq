import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { findUser } from '../../infra/repository';
import { appUser } from '../../infra/schema';
import {
  canRunSessionParty,
  clearSessionUser,
  purchasingOwnerFindsSessionParty,
  readSessionParty,
} from './session-party.sql-escape';

const database = useTestDatabase();

function stampFields(tenant: SeededTenant, userId: string) {
  return { tenantId: tenant.id, createdBy: userId, updatedBy: userId };
}

/** The user ids and tenant of one test, set as the session's settings do in a request. */
async function sessionParty(
  tenantId: string,
  userId: string | null,
  read: (tx: AppDatabase) => Promise<string | null>,
): Promise<string | null> {
  return withTenantTransaction(
    database.app,
    { tenantId, branchIds: [], companyIds: [], userId: userId ?? uuidv7() },
    async (tx) => {
      if (userId === null) {
        await clearSessionUser(tx);
      }
      return read(tx);
    },
  );
}

async function insertAs(
  tenant: SeededTenant,
  values: { userKind?: string; partyId?: string | null },
): Promise<string> {
  const userId = uuidv7();
  await withTenantTransaction(
    database.app,
    { tenantId: tenant.id, branchIds: [], companyIds: [], userId },
    async (tx) => {
      await tx.insert(appUser).values({
        id: userId,
        ...stampFields(tenant, userId),
        employeeCode: `SUP-${userId}`,
        employeeCodeKey: `sup-${userId}`,
        displayName: 'SUP-0001.asha',
        ...values,
      });
    },
  );
  return userId;
}

/** The driver error under drizzle's wrapper names the check that refused the row. */
function refusedBy(constraint: string) {
  return { cause: expect.objectContaining({ constraint }) };
}

describe('Supplier users and the session supplier (SUP-A01)', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('SUP-A01 TC1 an existing user reads as staff with no supplier', async () => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture has no tenant.');
    }
    const userId = await insertAs(tenant, {});
    const user = await withTenantTransaction(
      database.app,
      { tenantId: tenant.id, branchIds: [], companyIds: [], userId },
      (tx) => findUser(tx, userId),
    );
    expect(user?.userKind).toBe('staff');
    expect(user?.partyId).toBeNull();
  });

  it.each([
    [
      'a supplier user without a supplier',
      { userKind: 'supplier', partyId: null },
      'app_user_party_chk',
    ],
    [
      'a staff user with a supplier',
      { userKind: 'staff', partyId: uuidv7() },
      'app_user_party_chk',
    ],
    ['an unknown user kind', { userKind: 'vendor', partyId: null }, 'app_user_kind_chk'],
  ])('SUP-A01 TC2 %s is refused', async (_case, values, constraint) => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture has no tenant.');
    }
    await expect(insertAs(tenant, values)).rejects.toMatchObject(refusedBy(constraint));
  });

  it('SUP-A01 TC2 a supplier user keeps its supplier', async () => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture has no tenant.');
    }
    const partyId = uuidv7();
    const supplierId = await insertAs(tenant, { userKind: 'supplier', partyId });
    const stored = await withTenantTransaction(
      database.app,
      { tenantId: tenant.id, branchIds: [], companyIds: [], userId: supplierId },
      (tx) => findUser(tx, supplierId),
    );
    expect(stored?.userKind).toBe('supplier');
    expect(stored?.partyId).toBe(partyId);
  });

  it('SUP-A01 TC3 the session supplier is the supplier of the signed-in supplier user only', async () => {
    const tenant = database.fixture.tenants[0];
    const other = database.fixture.tenants[1];
    if (!tenant || !other) {
      throw new Error('The fixture needs two tenants.');
    }
    const partyId = uuidv7();
    const supplierId = await insertAs(tenant, { userKind: 'supplier', partyId });
    const staffId = await insertAs(tenant, {});

    expect(await sessionParty(tenant.id, supplierId, readSessionParty)).toBe(partyId);
    expect(await sessionParty(tenant.id, staffId, readSessionParty)).toBeNull();
    // A system caller: a user id with no app_user row.
    expect(await sessionParty(tenant.id, uuidv7(), readSessionParty)).toBeNull();
    // No app.user_id at all.
    expect(await sessionParty(tenant.id, null, readSessionParty)).toBeNull();
    // The same user id under another tenant.
    expect(await sessionParty(other.id, supplierId, readSessionParty)).toBeNull();
  });

  it('SUP-A01 TC4 the app role may run the session supplier function', async () => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture has no tenant.');
    }
    const partyId = uuidv7();
    const supplierId = await insertAs(tenant, { userKind: 'supplier', partyId });
    // `database.app` connects as the app role, so a refused execute would throw here.
    expect(await sessionParty(tenant.id, supplierId, readSessionParty)).toBe(partyId);
    const privilege = await withTenantTransaction(
      database.app,
      { tenantId: tenant.id, branchIds: [], companyIds: [], userId: supplierId },
      canRunSessionParty,
    );
    expect(privilege).toBe(true);
  });

  it('SUP-A01 TC4 the purchasing migration role can find the function for its policies', async () => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture has no tenant.');
    }
    const found = await withTenantTransaction(
      database.app,
      { tenantId: tenant.id, branchIds: [], companyIds: [], userId: uuidv7() },
      purchasingOwnerFindsSessionParty,
    );
    expect(found).toBe(true);
  });
});
