import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { applyItemChange } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import {
  materialRequest,
  materialRequestLine,
  reservation,
} from '../../infra/material-request-schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
const home = () => homeTenant(database);

interface Setup {
  tenant: SeededTenant;
  branchId: string;
  lineId: string;
  stockKeyId: string;
}

/** Writes one item, place, stock key, request and line on the branch, inside the open transaction. */
async function seedLineAndKey(
  tx: AppDatabase,
  tenant: SeededTenant,
  branchIndex: 0 | 1,
): Promise<Setup> {
  const user = tenant.users.corporate;
  const branchId = tenantBranchId(tenant, branchIndex);
  const item = sampleItem({ code: `item_a_${uuidv7().slice(-6)}` });
  await applyItemChange({ tx, tenantId: tenant.id, change: { item, variant: null } });
  const placeId = uuidv7();
  await insertLocation(tx, {
    id: placeId,
    branchId,
    parentId: null,
    locationType: 'production',
    code: `prod_${placeId.slice(-6)}`,
    name: 'Production',
    path: `prod_${placeId.slice(-6)}`,
    tenantId: tenant.id,
    actorId: user.id,
    at: new Date(),
  });
  const stamp = { tenantId: tenant.id, branchId, createdBy: user.id, updatedBy: user.id };
  const requestId = uuidv7();
  await tx.insert(materialRequest).values({
    ...stamp,
    id: requestId,
    number: `MR-${requestId.slice(-6)}`,
    state: 'open',
    neededBy: '2026-12-15',
    raisedOn: '2026-12-10',
    toLocationId: placeId,
    raisedByName: 'Sample Clerk',
  });
  const lineId = uuidv7();
  await tx.insert(materialRequestLine).values({
    ...stamp,
    id: lineId,
    materialRequestId: requestId,
    lineNo: 1,
    itemId: item.id,
    requestedQuantityValue: '10',
    requestedQuantityUnit: 'EA',
    requestedBase: '10',
  });
  const key = await internStockKey(
    tx,
    writeStamp(user),
    availableOwnKey({ branchId, itemId: item.id, locationId: placeId }),
  );
  return { tenant, branchId, lineId, stockKeyId: key.id };
}

function insertReservation(
  tx: AppDatabase,
  setup: Setup,
  overrides: Partial<typeof reservation.$inferInsert> = {},
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  const actorId = setup.tenant.users.corporate.id;
  return tx
    .insert(reservation)
    .values({
      tenantId: setup.tenant.id,
      branchId: setup.branchId,
      createdBy: actorId,
      updatedBy: actorId,
      id,
      materialRequestLineId: setup.lineId,
      stockKeyId: setup.stockKeyId,
      reservedBase: '10',
      policyId: 'policy_a',
      policyVersion: 1,
      reservedByName: 'Sample Clerk',
      ...overrides,
    })
    .then(() => id);
}

function reservationSubject(): TenantIsolationSubject {
  return {
    name: 'inventory.reservation',
    schema: 'inventory',
    table: 'reservation',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => insertReservation(tx, await seedLineAndKey(tx, tenant, 0)),
    readById: async (tx, id) =>
      (await tx.select().from(reservation).where(eq(reservation.id, id)))[0] ?? null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(reservation)
          .set({ reservedByName: 'Touched' })
          .where(eq(reservation.id, id))
          .returning({ id: reservation.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await insertReservation(tx, await seedLineAndKey(tx, victim, 0));
    },
  };
}

defineTenantIsolation(reservationSubject());

describe('inventory reservation table', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MRI-T04 TC1 stores a reservation on a line and a key and reads it back', async () => {
    const user = home().users.corporate;
    const id = await asUser(database, user, async (tx) =>
      insertReservation(tx, await seedLineAndKey(tx, home(), 0)),
    );
    const [row] = await asUser(database, user, (tx) =>
      tx.select().from(reservation).where(eq(reservation.id, id)),
    );
    expect(row).toMatchObject({
      reservedBase: '10.000000',
      consumedBase: '0.000000',
      releasedBase: '0.000000',
      policyId: 'policy_a',
      policyVersion: 1,
      reservedByName: 'Sample Clerk',
    });
  });

  it('MRI-T04 TC2 refuses more consumed and released than reserved, and a zero reserved quantity', async () => {
    const user = home().users.corporate;
    const setup = await asUser(database, user, (tx) => seedLineAndKey(tx, home(), 0));
    const attempt = (overrides: Partial<typeof reservation.$inferInsert>) =>
      asUser(database, user, (tx) => insertReservation(tx, setup, overrides));
    await expectPostgres('23514', () => attempt({ consumedBase: '6', releasedBase: '5' }));
    await expectPostgres('23514', () => attempt({ reservedBase: '0' }));
    await attempt({ consumedBase: '6', releasedBase: '4' });
  });

  it('MRI-T04 TC3 refuses a line or a key from another branch', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const first = await asUser(database, user, (tx) => seedLineAndKey(tx, tenant, 0));
    const second = await asUser(database, user, (tx) => seedLineAndKey(tx, tenant, 1));
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        insertReservation(tx, first, { materialRequestLineId: second.lineId }),
      ),
    );
    await expectPostgres('23503', () =>
      asUser(database, user, (tx) =>
        insertReservation(tx, first, { stockKeyId: second.stockKeyId }),
      ),
    );
  });

  it('MRI-T04 TC4 keeps one branch user out of the other branch reservation', async () => {
    const tenant = home();
    const user = tenant.users.corporate;
    const setup = await asUser(database, user, (tx) => seedLineAndKey(tx, tenant, 1));
    const id = await asUser(database, user, (tx) => insertReservation(tx, setup));
    await expectHidden(
      database,
      tenantBranchUser(tenant, 0),
      async (tx) => (await tx.select().from(reservation).where(eq(reservation.id, id)))[0] ?? null,
    );
    await expectCheckViolation(() =>
      asUser(database, tenantBranchUser(tenant, 0), (tx) => insertReservation(tx, setup)),
    );
  });

  it('MRI-T04 TC7 refuses deleting a request line that has a reservation', async () => {
    const user = home().users.corporate;
    const setup = await asUser(database, user, async (tx) => {
      const seeded = await seedLineAndKey(tx, home(), 0);
      await insertReservation(tx, seeded);
      return seeded;
    });
    await expectPostgres('23001', () =>
      asUser(database, user, (tx) =>
        tx.delete(materialRequestLine).where(eq(materialRequestLine.id, setup.lineId)),
      ),
    );
  });
});
