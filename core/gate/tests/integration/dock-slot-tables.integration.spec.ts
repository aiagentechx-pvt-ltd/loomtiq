import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, defineTenantIsolation, expectPostgres, type SeededTenant } from '@loomtiq/testing';
import { isUniqueViolationOn } from '@loomtiq/write';
import {
  findBookedSlotsOverlapping,
  findDockSlot,
  findOpenSlotLinks,
} from '../../infra/dock-slot-repository';
import {
  gateDockSlot,
  gateDockSlotExpectedReceipt,
  OPEN_SLOT_FOR_RECEIPT_INDEX,
} from '../../infra/schema';
import {
  database,
  home,
  insertDoorIn,
  insertSlotIn,
  readAs,
  storeDoor,
  storeVisit,
  type StoredSlot,
} from './gate-fixture';
import { isolationSubject } from './gate-isolation';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

async function insertSlotFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const user = tenant.users.corporate;
  const branchId = tenant.branches[0]?.id ?? '';
  const dockDoorId = await insertDoorIn(tx, user, { branchId, code: uuidv7().slice(-20) });
  return insertSlotIn(tx, user, { branchId, dockDoorId, expectedReceiptIds: [uuidv7()] });
}

async function insertSlotLinkFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const gateDockSlotId = await insertSlotFor(tx, tenant);
  const [link] = await tx
    .select({ id: gateDockSlotExpectedReceipt.id })
    .from(gateDockSlotExpectedReceipt)
    .where(eq(gateDockSlotExpectedReceipt.gateDockSlotId, gateDockSlotId));
  if (!link) {
    throw new Error(`slot ${gateDockSlotId} has no link`);
  }
  return link.id;
}

// #2028 TC5: two-tenant isolation
defineTenantIsolation(isolationSubject(gateDockSlot, 'gate_dock_slot', insertSlotFor));
defineTenantIsolation(
  isolationSubject(
    gateDockSlotExpectedReceipt,
    'gate_dock_slot_expected_receipt',
    insertSlotLinkFor,
  ),
);

describe('dock slot tables', () => {
  let door = '';
  beforeEach(async () => {
    await database.reset();
    door = await storeDoor('DOCK-1');
  });

  const storeSlot = (slot: Partial<StoredSlot> = {}) =>
    asUser(database, home().user, (tx) =>
      insertSlotIn(tx, home().user, {
        branchId: home().branch.id,
        dockDoorId: door,
        expectedReceiptIds: [uuidv7()],
        ...slot,
      }),
    );
  const changeSlot = (id: string, values: Partial<typeof gateDockSlot.$inferInsert>) =>
    asUser(database, home().user, (tx) =>
      tx.update(gateDockSlot).set(values).where(eq(gateDockSlot.id, id)),
    );

  it('#2028 TC1 refuses a second open slot for the same expected receipt', async () => {
    const receipt = uuidv7();
    const slot = await storeSlot({ expectedReceiptIds: [receipt] });

    await expect(storeSlot({ expectedReceiptIds: [receipt] })).rejects.toSatisfy((error) =>
      isUniqueViolationOn(error, OPEN_SLOT_FOR_RECEIPT_INDEX),
    );

    expect(await readAs(home().user, (tx) => findOpenSlotLinks(tx, [receipt]))).toEqual([
      { gateDockSlotId: slot, expectedReceiptId: receipt },
    ]);
  });

  it('#2028 TC2 takes another slot for an expected receipt whose link is no longer open', async () => {
    const receipt = uuidv7();
    const slot = await storeSlot({ expectedReceiptIds: [receipt] });
    await asUser(database, home().user, (tx) =>
      tx
        .update(gateDockSlotExpectedReceipt)
        .set({ open: false })
        .where(eq(gateDockSlotExpectedReceipt.gateDockSlotId, slot)),
    );

    const newSlot = await storeSlot({ expectedReceiptIds: [receipt] });

    expect(await readAs(home().user, (tx) => findOpenSlotLinks(tx, [receipt]))).toEqual([
      { gateDockSlotId: newSlot, expectedReceiptId: receipt },
    ]);
  });

  it('#2028 TC3 refuses a window that ends before it starts, a badly written time and an unknown status', async () => {
    const slot = await storeSlot();

    for (const values of [
      { endTime: '08:30' },
      { endTime: '09:00' },
      { startTime: '9:00' },
      { endTime: '24:00' },
      { status: 'late' as never },
    ]) {
      await expectPostgres(CHECK_VIOLATION, () => changeSlot(slot, values));
    }
  });

  it('#2028 TC4 keeps the visit of a slot and its status arrived together', async () => {
    const slot = await storeSlot();
    const arrivedVisitId = await storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [uuidv7()],
    });

    await expectPostgres(CHECK_VIOLATION, () => changeSlot(slot, { arrivedVisitId }));
    await expectPostgres(CHECK_VIOLATION, () => changeSlot(slot, { status: 'arrived' }));
    await changeSlot(slot, { status: 'arrived', arrivedVisitId });

    const stored = await readAs(home().user, (tx) =>
      findDockSlot(tx, { branchId: home().branch.id, dockSlotId: slot }),
    );
    expect(stored).toMatchObject({ status: 'arrived', arrivedVisitId });
  });

  it('#2028 TC6 refuses a door of another branch', async () => {
    const elsewhere = await storeDoor('DOCK-1', home().otherBranch.id);

    await expectPostgres(FOREIGN_KEY_VIOLATION, () => storeSlot({ dockDoorId: elsewhere }));
  });

  it('#2028 finds the booked slots whose window overlaps, and not one that only touches', async () => {
    const slot = await storeSlot({ startTime: '09:00', endTime: '10:00' });
    const overlapping = (startTime: string, endTime: string) =>
      readAs(home().user, (tx) =>
        findBookedSlotsOverlapping(tx, {
          branchId: home().branch.id,
          window: { dockDoorId: door, slotDate: '2026-12-07', startTime, endTime },
        }),
      );

    expect((await overlapping('09:30', '10:30')).map((found) => found.id)).toEqual([slot]);
    expect((await overlapping('08:00', '11:00')).map((found) => found.id)).toEqual([slot]);
    expect(await overlapping('10:00', '11:00')).toEqual([]);
    expect(await overlapping('08:00', '09:00')).toEqual([]);
  });
});
