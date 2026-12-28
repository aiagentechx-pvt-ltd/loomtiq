import { dockDoorErrors, dockSlotErrors, gateCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { bookDockSlotCommand } from '../../index';
import { lockDockDoor } from '../../infra/dock-door-repository';
import { gateDockSlot, gateDockSlotExpectedReceipt } from '../../infra/schema';
import { refusalOf, switchDoorOff, TIME_TO_ASK_FOR_THE_LOCK_MS } from './dock-door-fixture';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  insertVisitIn,
  optionsFor,
  readAs,
  storeDoor,
  storeVisit,
} from './gate-fixture';

const storedSlots = () =>
  readAs(home().user, (tx) => tx.select().from(gateDockSlot).orderBy(gateDockSlot.id));
const storedLinks = () =>
  readAs(home().user, (tx) => tx.select().from(gateDockSlotExpectedReceipt));

describe('book a dock slot', () => {
  let door = '';
  let receipts = new ExpectedReceipts();
  beforeEach(async () => {
    await database.reset();
    door = await storeDoor('DOCK-1');
    receipts = new ExpectedReceipts();
  });

  /** Books 09:00 to 10:00 on door 1 for a receipt of its own, unless the test says otherwise. */
  async function book(slot: object = {}, granted?: readonly string[]) {
    return executeCommand(
      await callerWith(home().user, granted),
      bookDockSlotCommand(optionsFor(receipts)),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-07',
        dockDoorId: door,
        slotDate: '2026-12-08',
        startTime: '09:00',
        endTime: '10:00',
        expectedReceiptIds: [receipts.add('submitted')],
        ...slot,
      },
    );
  }
  const outcomeOf = (slot: object) => refusalOf(book(slot));
  const halfAnHourLater = { startTime: '09:30', endTime: '10:30' };

  it('#2029 TC1 books a window at a door for two expected receipts, with an audit row', async () => {
    const expectedReceiptIds = [receipts.add('submitted'), receipts.add('submitted')];

    const { dockSlotId, status, version } = (await book({ expectedReceiptIds })).data;

    expect({ status, version }).toEqual({ status: 'booked', version: 1 });
    expect(await storedSlots()).toMatchObject([
      {
        id: dockSlotId,
        dockDoorId: door,
        slotDate: '2026-12-08',
        startTime: '09:00',
        endTime: '10:00',
        status: 'booked',
        bookedByName: home().user.email,
      },
    ]);
    const links = await storedLinks();
    expect(links.map((link) => [link.expectedReceiptId, link.open]).sort()).toEqual(
      expectedReceiptIds.map((id) => [id, true]).sort(),
    );
    const audited = await auditedValues(home().user, dockSlotId);
    expect(audited.get('dock_door')).toBe('DOCK-1');
    expect(audited.get('start_time')).toBe('09:00');
    expect(audited.get('status')).toBe('booked');
  });

  it('#2029 TC2 refuses a window that overlaps another slot of the door, and writes nothing', async () => {
    await book();

    expect(await outcomeOf(halfAnHourLater)).toBe(dockSlotErrors.dockSlotOverlap.code);
    expect(await storedSlots()).toHaveLength(1);
    expect(await storedLinks()).toHaveLength(1);
  });

  it('#2029 TC3 books a window that starts when the other one ends', async () => {
    await book();

    expect(await outcomeOf({ startTime: '10:00', endTime: '11:00' })).toBe('done');
  });

  it('#2029 TC4 books an overlapping window at another door or on another date', async () => {
    await book();
    const secondDoor = await storeDoor('DOCK-2');

    expect(await outcomeOf({ ...halfAnHourLater, dockDoorId: secondDoor })).toBe('done');
    expect(await outcomeOf({ ...halfAnHourLater, slotDate: '2026-12-09' })).toBe('done');
  });

  it('#2029 TC5 gives a window to one of two bookings sent at once', async () => {
    const outcomes = await Promise.all([outcomeOf({}), outcomeOf({})]);

    expect(outcomes.sort()).toEqual([dockSlotErrors.dockSlotOverlap.code, 'done']);
    expect(await storedSlots()).toHaveLength(1);
  });

  it('#2029 TC6 refuses an expected receipt that has a booked slot already', async () => {
    const expectedReceiptIds = [receipts.add('submitted')];
    await book({ expectedReceiptIds });

    const again = await outcomeOf({ expectedReceiptIds, startTime: '11:00', endTime: '12:00' });

    expect(again).toBe(dockSlotErrors.expectedReceiptHasOpenSlot.code);
    expect(await storedSlots()).toHaveLength(1);
  });

  it('#2029 TC7 refuses an expected receipt that is on site, a draft, voided, unknown or of another branch', async () => {
    const onSite = receipts.add('submitted');
    await storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [onSite],
    });
    const outcomeFor = (id: string) => outcomeOf({ expectedReceiptIds: [id] });

    expect(await outcomeFor(onSite)).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    for (const status of ['draft', 'voided']) {
      expect(await outcomeFor(receipts.add(status))).toBe(
        gateCommandErrors.expectedReceiptNotSubmitted.code,
      );
    }
    for (const id of [uuidv7(), receipts.add('submitted', home().otherBranch.id)]) {
      expect(await outcomeFor(id)).toBe(gateCommandErrors.expectedReceiptNotFound.code);
    }
  });

  it('#2029 refuses a receipt that is let in while the booking waits for the door', async () => {
    const receipt = receipts.add('submitted');
    let booked = Promise.resolve('');

    await asUser(database, home().user, async (tx) => {
      await lockDockDoor(tx, { branchId: home().branch.id, dockDoorId: door });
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
    await switchDoorOff(door);

    expect(await outcomeOf({})).toBe(dockDoorErrors.dockDoorInactive.code);
    for (const dockDoorId of [uuidv7(), elsewhere]) {
      expect(await outcomeOf({ dockDoorId })).toBe(dockDoorErrors.dockDoorNotFound.code);
    }
  });

  it('#2029 TC9 refuses a person who may only view the slots', async () => {
    await expect(book({}, ['gate.dock-slot.view'])).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedSlots()).toEqual([]);
  });

  it('#2029 books one slot when the same command arrives twice', async () => {
    const sameSlot = { commandId: uuidv7(), expectedReceiptIds: [receipts.add('submitted')] };

    const [first, second] = [await book(sameSlot), await book(sameSlot)];

    expect(second.data).toEqual(first.data);
    expect(await storedSlots()).toHaveLength(1);
  });
});
