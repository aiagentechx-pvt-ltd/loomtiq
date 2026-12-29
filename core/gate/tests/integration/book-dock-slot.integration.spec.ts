import { dockDoorErrors, dockSlotErrors, gateCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { lockDockDoor } from '../../infra/dock-door-repository';
import { refusalOf, switchDoorOff, TIME_TO_ASK_FOR_THE_LOCK_MS } from './dock-door-fixture';
import { linksOf, slotsAtFirstDoor, storedSlots, type SlotCommands } from './dock-slot-fixture';
import {
  auditedValues,
  database,
  home,
  insertVisitIn,
  storeDoor,
  storeVisit,
} from './gate-fixture';

/** Without the door's lock, two bookings can still happen to take turns; with this many that is very unlikely. */
const BOOKINGS_AT_ONCE = 8;

describe('book a dock slot', () => {
  let slots: SlotCommands;
  beforeEach(async () => {
    slots = await slotsAtFirstDoor();
  });

  const outcomeOf = (slot: object) => refusalOf(slots.book(slot));
  const halfAnHourLater = { startTime: '09:30', endTime: '10:30' };

  it('#2029 TC1 books a window at a door for two expected receipts, with an audit row', async () => {
    const expectedReceiptIds = [slots.receipts.add('submitted'), slots.receipts.add('submitted')];

    const { dockSlotId, status, version } = (await slots.book({ expectedReceiptIds })).data;

    expect({ status, version }).toEqual({ status: 'booked', version: 1 });
    expect(await storedSlots()).toMatchObject([
      {
        id: dockSlotId,
        dockDoorId: slots.dockDoorId,
        slotDate: '2026-12-08',
        startTime: '09:00',
        endTime: '10:00',
        status: 'booked',
        bookedByName: home().user.email,
      },
    ]);
    expect(await linksOf(dockSlotId)).toEqual(new Map(expectedReceiptIds.map((id) => [id, true])));
    const audited = await auditedValues(home().user, dockSlotId);
    expect(audited.get('dock_door')).toBe('DOCK-1');
    expect(audited.get('start_time')).toBe('09:00');
    expect(audited.get('expected_receipt_ids')).toContain(expectedReceiptIds[0]);
  });

  it('#2029 TC2 refuses a window that overlaps another slot of the door, and writes nothing', async () => {
    await slots.book();

    expect(await outcomeOf(halfAnHourLater)).toBe(dockSlotErrors.dockSlotOverlap.code);
    expect(await storedSlots()).toHaveLength(1);
  });

  it('#2029 TC3 books a window that starts when the other one ends', async () => {
    await slots.book();

    expect(await outcomeOf({ startTime: '10:00', endTime: '11:00' })).toBe('done');
  });

  it('#2029 TC4 books an overlapping window at another door or on another date', async () => {
    await slots.book();
    const secondDoor = await storeDoor('DOCK-2');

    expect(await outcomeOf({ ...halfAnHourLater, dockDoorId: secondDoor })).toBe('done');
    expect(await outcomeOf({ ...halfAnHourLater, slotDate: '2026-12-09' })).toBe('done');
  });

  it('#2029 TC5 gives a window to one of many bookings sent at once', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: BOOKINGS_AT_ONCE }, () => outcomeOf({})),
    );

    expect(outcomes.filter((outcome) => outcome === 'done')).toHaveLength(1);
    expect(new Set(outcomes)).toEqual(new Set(['done', dockSlotErrors.dockSlotOverlap.code]));
    expect(await storedSlots()).toHaveLength(1);
  });

  it('#2029 TC6 refuses an expected receipt that has a booked slot already', async () => {
    const expectedReceiptIds = [slots.receipts.add('submitted')];
    await slots.book({ expectedReceiptIds });

    const again = await outcomeOf({ expectedReceiptIds, startTime: '11:00', endTime: '12:00' });

    expect(again).toBe(dockSlotErrors.expectedReceiptHasOpenSlot.code);
    expect(await storedSlots()).toHaveLength(1);
  });

  it('#2029 TC7 refuses an expected receipt that is on site, a draft, voided, unknown or of another branch', async () => {
    const onSite = slots.receipts.add('submitted');
    await storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [onSite],
    });
    const outcomeFor = (id: string) => outcomeOf({ expectedReceiptIds: [id] });

    expect(await outcomeFor(onSite)).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    for (const status of ['draft', 'voided']) {
      expect(await outcomeFor(slots.receipts.add(status))).toBe(
        gateCommandErrors.expectedReceiptNotSubmitted.code,
      );
    }
    for (const id of [uuidv7(), slots.receipts.add('submitted', home().otherBranch.id)]) {
      expect(await outcomeFor(id)).toBe(gateCommandErrors.expectedReceiptNotFound.code);
    }
  });

  it('#2029 refuses a receipt that is let in while the booking waits for the door', async () => {
    const receipt = slots.receipts.add('submitted');
    let booked = Promise.resolve('');

    await asUser(database, home().user, async (tx) => {
      await lockDockDoor(tx, { branchId: home().branch.id, dockDoorId: slots.dockDoorId });
      booked = outcomeOf({ expectedReceiptIds: [receipt] });
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
      await insertVisitIn(tx, home().user, {
        branchId: home().branch.id,
        gateInAt: new Date(),
        expectedReceiptIds: [receipt],
      });
    });

    expect(await booked).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    expect(await storedSlots()).toEqual([]);
  });

  it('#2029 TC8 refuses a door that is switched off, unknown or of another branch', async () => {
    const elsewhere = await storeDoor('DOCK-1', home().otherBranch.id);
    await switchDoorOff(slots.dockDoorId);

    expect(await outcomeOf({})).toBe(dockDoorErrors.dockDoorInactive.code);
    for (const dockDoorId of [uuidv7(), elsewhere]) {
      expect(await outcomeOf({ dockDoorId })).toBe(dockDoorErrors.dockDoorNotFound.code);
    }
  });

  it('#2029 TC9 refuses a person who may only view the slots', async () => {
    await expect(slots.book({}, ['gate.dock-slot.view'])).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(await storedSlots()).toEqual([]);
  });

  it('#2029 books one slot when the same command arrives twice', async () => {
    const sameSlot = { commandId: uuidv7(), expectedReceiptIds: [slots.receipts.add('submitted')] };

    const [first, second] = [await slots.book(sameSlot), await slots.book(sameSlot)];

    expect(second.data).toEqual(first.data);
    expect(await storedSlots()).toHaveLength(1);
  });
});
