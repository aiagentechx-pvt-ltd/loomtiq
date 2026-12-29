import { asUser } from '@loomtiq/testing';
import { readDockSchedule } from '../../application/read-dock-schedule';
import { endSlots } from '../../infra/dock-slot-repository';
import { doorReader, giveDoor, stampOf, switchDoorOff } from './dock-door-fixture';
import { slotsAtFirstDoor, type SlotCommands } from './dock-slot-fixture';
import {
  database,
  ExpectedReceipts,
  home,
  insertSlotIn,
  storeDoor,
  storeVisit,
  VEHICLE_REF,
} from './gate-fixture';

const DATE = '2026-12-08';
const READ_AT = new Date('2026-12-08T04:05:00.000Z');

describe('the dock schedule of a branch', () => {
  let receipts: ExpectedReceipts;
  let slots: SlotCommands;
  beforeEach(async () => {
    receipts = new ExpectedReceipts();
    slots = await slotsAtFirstDoor(receipts);
  });

  const schedule = (clock?: { date: string; time: string }, branchId = home().branch.id) =>
    readDockSchedule(
      {
        ...doorReader(),
        ports: { lookupExpectedReceipts: receipts.lookup },
        now: () => READ_AT,
        branchClockOf: clock && (() => Promise.resolve(clock)),
      },
      branchId,
      { slotDate: DATE },
    );

  const book = async (slot: object = {}) => (await slots.book(slot)).data.dockSlotId;
  const vehicleWith = (receipt: string) =>
    storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: READ_AT,
      expectedReceiptIds: [receipt],
    });

  /** The slots of each door, in the order the schedule lists them. */
  const slotsByDoor = async () =>
    (await schedule()).doors.map((door) => door.slots.map((entry) => entry.slot.id));

  it('#2032 TC1 shows each door with the vehicle on it and its slots in time order', async () => {
    const secondDoor = await storeDoor('DOCK-2');
    const receipt = receipts.add('submitted');
    const vehicle = await vehicleWith(receipt);
    await giveDoor(vehicle, slots.dockDoorId);
    const later = await book({ dockDoorId: secondDoor, startTime: '14:00', endTime: '15:00' });
    const earlier = await book({ dockDoorId: secondDoor });

    const { doors } = await schedule();

    expect(doors).toMatchObject([
      {
        dockDoor: { id: slots.dockDoorId, code: 'DOCK-1' },
        vehicleOnDoor: {
          gateVisitId: vehicle,
          vehicleRef: VEHICLE_REF,
          expectedReceipts: [{ id: receipt, number: 'ER-1' }],
        },
        slots: [],
      },
      { dockDoor: { code: 'DOCK-2' }, vehicleOnDoor: null },
    ]);
    expect(doors[1]?.slots.map((entry) => entry.slot.id)).toEqual([earlier, later]);
  });

  it('#2032 TC2 TC3 says how late a slot is by the clock of the branch', async () => {
    await book();
    const lateAt = async (time: string) => {
      const { asOf, doors } = await schedule({ date: DATE, time });
      expect(asOf).toBe(READ_AT.toISOString());
      return doors[0]?.slots[0];
    };

    expect(await lateAt('10:05')).toMatchObject({ late: true, lateMinutes: 65 });
    expect(await lateAt('09:00')).toMatchObject({ late: true, lateMinutes: 0 });
    expect(await lateAt('08:59')).toMatchObject({ late: false, lateMinutes: null });
  });

  it('#2032 TC4 calls a booked slot of yesterday late, without minutes', async () => {
    await book();

    const { doors } = await schedule({ date: '2026-12-09', time: '08:00' });

    expect(doors[0]?.slots).toMatchObject([{ late: true, lateMinutes: null }]);
  });

  it('#2032 TC5 TC10 leaves out a cancelled slot, and one whose vehicle was let in and is on another door', async () => {
    const secondDoor = await storeDoor('DOCK-2');
    const receipt = receipts.add('submitted');
    const arrived = await book({ expectedReceiptIds: [receipt] });
    await slots.cancel(await book({ startTime: '11:00', endTime: '12:00' }));
    const arrivedVisitId = await vehicleWith(receipt);
    await asUser(database, home().user, (tx) =>
      endSlots(tx, {
        dockSlotIds: [arrived],
        ending: { status: 'arrived', arrivedVisitId },
        stamp: stampOf(home().user),
      }),
    );
    await giveDoor(arrivedVisitId, secondDoor);

    const { doors } = await schedule();

    expect(doors).toMatchObject([
      { vehicleOnDoor: null, slots: [] },
      { vehicleOnDoor: { gateVisitId: arrivedVisitId }, slots: [] },
    ]);
  });

  it('#2032 TC6 leaves out a slot once all its receipts are voided', async () => {
    const [first, second] = [receipts.add('submitted'), receipts.add('submitted')];
    const slot = await book({ expectedReceiptIds: [first, second] });

    receipts.void(first);
    expect(await slotsByDoor()).toEqual([[slot]]);

    receipts.void(second);
    expect(await slotsByDoor()).toEqual([[]]);
  });

  it('#2032 TC7 lists no slot of another date or another branch', async () => {
    const branchId = home().otherBranch.id;
    const elsewhere = await storeDoor('DOCK-9', branchId);
    await book({ slotDate: '2026-12-09' });
    await asUser(database, home().user, (tx) =>
      insertSlotIn(tx, home().user, {
        branchId,
        dockDoorId: elsewhere,
        slotDate: DATE,
        expectedReceiptIds: [receipts.add('submitted', branchId)],
      }),
    );

    expect(await slotsByDoor()).toEqual([[]]);
    const other = await schedule(undefined, branchId);
    expect(other.doors.map((door) => [door.dockDoor.code, door.slots.length])).toEqual([
      ['DOCK-9', 1],
    ]);
  });

  it('#2032 TC8 leaves out a door that is switched off', async () => {
    await switchDoorOff(slots.dockDoorId);

    expect((await schedule()).doors).toEqual([]);
  });

  it('#2032 TC9 calls nothing late and gives no instant when the host has no clock', async () => {
    await book();

    const { asOf, doors } = await schedule();

    expect(asOf).toBeNull();
    expect(doors[0]?.slots).toMatchObject([{ late: false, lateMinutes: null }]);
  });
});
