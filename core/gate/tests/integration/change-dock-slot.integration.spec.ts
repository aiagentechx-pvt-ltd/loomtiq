import { and, eq, isNotNull } from 'drizzle-orm';
import { dockDoorErrors, dockSlotErrors, gateCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readDockSlot } from '../../application/read-dock-slot';
import { saveDockDoorCommand } from '../../index';
import { endSlots } from '../../infra/dock-slot-repository';
import {
  doorReader,
  refusalOf,
  stampOf,
  TIME_TO_ASK_FOR_THE_LOCK_MS,
  vehicleOnSite,
} from './dock-door-fixture';
import { linksOf, slotsAtFirstDoor, storedSlots, type SlotCommands } from './dock-slot-fixture';
import {
  callerWith,
  database,
  home,
  insertVisitIn,
  optionsFor,
  readAs,
  storeDoor,
} from './gate-fixture';

/** What the audit trail says each field of the slot changed from and to. */
const auditedChanges = (dockSlotId: string) =>
  readAs(home().user, async (tx) => {
    const rows = await tx
      .select()
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entityId, dockSlotId), isNotNull(auditEntryProbe.beforeValue)));
    return new Map(rows.map((row) => [row.fieldName, [row.beforeValue, row.afterValue]]));
  });

const halfPastNine = { startTime: '09:30', endTime: '10:30' };
const tenToEleven = { startTime: '10:00', endTime: '11:00' };

describe('change and cancel a dock slot', () => {
  let slots: SlotCommands;
  beforeEach(async () => {
    slots = await slotsAtFirstDoor();
  });

  /** A booked slot, with what a change that keeps its receipts must send. */
  async function booked(slot: object = {}) {
    const expectedReceiptIds = [slots.receipts.add('submitted')];
    const { dockSlotId } = (await slots.book({ expectedReceiptIds, ...slot })).data;
    return { dockSlotId, expectedReceiptIds };
  }

  const reader = () => ({
    ...doorReader(),
    ports: { lookupExpectedReceipts: slots.receipts.lookup },
  });
  const read = (dockSlotId: string) => readDockSlot(reader(), home().branch.id, dockSlotId);

  /** The write a gate-in makes when the vehicle of the slot is let in. */
  const markArrived = async ({ dockSlotId }: { dockSlotId: string }) => {
    const arrivedVisitId = await vehicleOnSite();
    await asUser(database, home().user, async (tx) => {
      const ending = { status: 'arrived', arrivedVisitId } as const;
      await endSlots(tx, { dockSlotIds: [dockSlotId], ending, stamp: stampOf(home().user) });
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
    });
  };

  const switchFirstDoorOff = async () =>
    executeCommand(await callerWith(home().user), saveDockDoorCommand(optionsFor(slots.receipts)), {
      commandId: uuidv7(),
      businessDate: '2026-12-07',
      dockDoorId: slots.dockDoorId,
      expectedVersion: 1,
      code: 'DOCK-1',
      name: 'Dock 1',
      status: 'inactive',
    });

  it('#2030 TC1 moves the window in place, with the old and the new one in the audit trail', async () => {
    const slot = await booked();

    const changed = await slots.change({ ...slot, ...tenToEleven });

    expect(changed.data).toMatchObject({ status: 'booked', version: 2 });
    expect(await storedSlots()).toMatchObject([
      { id: slot.dockSlotId, ...tenToEleven, version: 2 },
    ]);
    const audited = await auditedChanges(slot.dockSlotId);
    expect(audited.get('start_time')).toEqual(['09:00', '10:00']);
    expect(audited.get('end_time')).toEqual(['10:00', '11:00']);
  });

  it('#2030 TC2 refuses the window of another slot, and takes one that overlaps only its own', async () => {
    const slot = await booked();
    await booked({ startTime: '10:30', endTime: '11:30' });

    expect(await refusalOf(slots.change({ ...slot, ...tenToEleven }))).toBe(
      dockSlotErrors.dockSlotOverlap.code,
    );
    expect(await refusalOf(slots.change({ ...slot, ...halfPastNine }))).toBe('done');
  });

  it('#2030 TC3 refuses a stale version, and changes nothing', async () => {
    const slot = await booked();
    await slots.change({ ...slot, ...tenToEleven });

    await expect(slots.change({ ...slot, ...halfPastNine })).rejects.toMatchObject({
      conflict: { version: 2 },
    });
    await expect(slots.cancel(slot.dockSlotId)).rejects.toMatchObject({ conflict: { version: 2 } });
    expect(await storedSlots()).toMatchObject([{ ...tenToEleven, status: 'booked' }]);
  });

  it('#2030 TC4 books the slot for other receipts, and lets the one it drops be booked again', async () => {
    const [kept, dropped] = [slots.receipts.add('submitted'), slots.receipts.add('submitted')];
    const added = slots.receipts.add('submitted');
    const { dockSlotId } = await booked({ expectedReceiptIds: [kept, dropped] });

    await slots.change({ dockSlotId, expectedReceiptIds: [kept, added] });

    expect(await linksOf(dockSlotId)).toEqual(
      new Map([
        [kept, true],
        [dropped, false],
        [added, true],
      ]),
    );
    expect((await read(dockSlotId)).expectedReceipts.map((receipt) => receipt.id)).toEqual([
      kept,
      added,
    ]);
    const forDropped = { expectedReceiptIds: [dropped], ...tenToEleven };
    expect(await refusalOf(slots.book(forDropped))).toBe('done');
  });

  it('#2030 opens the link of a receipt again when a change brings it back', async () => {
    const slot = await booked();
    const other = [slots.receipts.add('submitted')];
    await slots.change({ ...slot, expectedReceiptIds: other });

    await slots.change({ ...slot, expectedVersion: 2 });

    const [first] = slot.expectedReceiptIds;
    expect(await linksOf(slot.dockSlotId)).toEqual(
      new Map([
        [first, true],
        [other[0], false],
      ]),
    );
  });

  it('#2030 TC5 refuses a receipt that has a booked slot elsewhere', async () => {
    const slot = await booked();
    const { expectedReceiptIds } = await booked(tenToEleven);

    expect(await refusalOf(slots.change({ ...slot, expectedReceiptIds }))).toBe(
      dockSlotErrors.expectedReceiptHasOpenSlot.code,
    );
    expect(await linksOf(slot.dockSlotId)).toEqual(new Map([[slot.expectedReceiptIds[0], true]]));
  });

  it('#2030 TC6 moves the slot to another door, under the overlap rule of that door', async () => {
    const secondDoor = await storeDoor('DOCK-2');
    const slot = await booked();
    await booked({ dockDoorId: secondDoor, ...halfPastNine });

    const move = (window: object) =>
      refusalOf(slots.change({ ...slot, ...window, dockDoorId: secondDoor }));

    expect(await move({})).toBe(dockSlotErrors.dockSlotOverlap.code);
    expect(await move({ startTime: '11:00', endTime: '12:00' })).toBe('done');
    expect((await auditedChanges(slot.dockSlotId)).get('dock_door')).toEqual(['DOCK-1', 'DOCK-2']);
  });

  it('#2030 TC6 swaps the doors of two slots at once without waiting for each other', async () => {
    const secondDoor = await storeDoor('DOCK-2');
    const [first, second] = [
      await booked(),
      await booked({ dockDoorId: secondDoor, startTime: '12:00', endTime: '13:00' }),
    ];

    const outcomes = await Promise.all([
      refusalOf(slots.change({ ...first, dockDoorId: secondDoor })),
      refusalOf(
        slots.change({
          ...second,
          dockDoorId: slots.dockDoorId,
          startTime: '12:00',
          endTime: '13:00',
        }),
      ),
    ]);

    expect(outcomes).toEqual(['done', 'done']);
  });

  it('#2030 TC7 refuses to change or cancel a slot that is cancelled or arrived', async () => {
    const [cancelled, arrived] = [await booked(), await booked(tenToEleven)];
    await slots.cancel(cancelled.dockSlotId);
    await markArrived(arrived);

    for (const slot of [cancelled, arrived]) {
      expect(await refusalOf(slots.change(slot))).toBe(dockSlotErrors.dockSlotNotOpen.code);
      expect(await refusalOf(slots.cancel(slot.dockSlotId))).toBe(
        dockSlotErrors.dockSlotNotOpen.code,
      );
    }
  });

  it('#2030 TC8 cancels a slot, keeps its receipts readable and lets them be booked again', async () => {
    const { dockSlotId, expectedReceiptIds } = await booked();

    const cancelled = await slots.cancel(dockSlotId);

    expect(cancelled.data).toMatchObject({ status: 'cancelled', version: 2 });
    expect(await linksOf(dockSlotId)).toEqual(new Map([[expectedReceiptIds[0], false]]));
    expect(await read(dockSlotId)).toMatchObject({
      status: 'cancelled',
      dockDoor: { code: 'DOCK-1' },
      expectedReceipts: [{ id: expectedReceiptIds[0], number: 'ER-1' }],
    });
    expect(await refusalOf(slots.book({ expectedReceiptIds }))).toBe('done');
  });

  it('#2030 TC10 refuses a change or a cancel under another key', async () => {
    const slot = await booked();

    for (const refused of [
      () => slots.change(slot, ['gate.dock-slot.save']),
      () => slots.cancel(slot.dockSlotId, 1, ['gate.dock-slot.save']),
      () => slots.cancel(slot.dockSlotId, 1, ['gate.dock-slot.edit']),
    ]) {
      await expect(refused()).rejects.toMatchObject({ code: 'AUTH-005' });
    }
    expect(await refusalOf(slots.change(slot, ['gate.dock-slot.edit']))).toBe('done');
  });

  it('#2030 TC11 lets a booking or a switch-off of the same door win, never both', async () => {
    const outcomes = await Promise.all([refusalOf(slots.book()), refusalOf(switchFirstDoorOff())]);

    expect([
      ['done', dockDoorErrors.dockDoorInUse.code],
      [dockDoorErrors.dockDoorInactive.code, 'done'],
    ]).toContainEqual(outcomes);
  });

  it('#2030 frees the window and the door of a slot whose receipts are all voided', async () => {
    const { expectedReceiptIds } = await booked();
    expectedReceiptIds.forEach((id) => slots.receipts.void(id));

    const replacement = await booked();
    await slots.cancel(replacement.dockSlotId);

    expect(await refusalOf(switchFirstDoorOff())).toBe('done');
  });

  it('#2030 refuses a receipt that is let in while the change waits for its old slot', async () => {
    const [slot, other] = [await booked(), await booked(tenToEleven)];
    const [receipt] = other.expectedReceiptIds;
    const visit = {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: other.expectedReceiptIds,
    };
    let changed = Promise.resolve('');

    await asUser(database, home().user, async (tx) => {
      const arrivedVisitId = await insertVisitIn(tx, home().user, visit);
      const ending = { status: 'arrived', arrivedVisitId } as const;
      await endSlots(tx, { dockSlotIds: [other.dockSlotId], ending, stamp: stampOf(home().user) });
      changed = refusalOf(slots.change({ ...slot, expectedReceiptIds: other.expectedReceiptIds }));
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
    });

    expect(await changed).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    expect((await linksOf(slot.dockSlotId)).has(receipt ?? '')).toBe(false);
  });

  it('#2030 TC12 opens no link of a slot whose vehicle is let in while it is being changed', async () => {
    const slot = await booked();
    const arrival = markArrived(slot);
    await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS / 2));

    const change = await refusalOf(
      slots.change({ ...slot, expectedReceiptIds: [slots.receipts.add('submitted')] }),
    );
    await arrival;

    expect(change).toBe(dockSlotErrors.dockSlotNotOpen.code);
    expect(await linksOf(slot.dockSlotId)).toEqual(new Map([[slot.expectedReceiptIds[0], false]]));
  });

  it('#2030 TC13 does not find a slot of another branch, nor an unknown one', async () => {
    const { dockSlotId } = await booked();
    const elsewhere = readDockSlot(reader(), home().otherBranch.id, dockSlotId);

    expect(await refusalOf(elsewhere)).toBe(dockSlotErrors.dockSlotNotFound.code);
    expect(await refusalOf(read('abc'))).toBe(dockSlotErrors.dockSlotNotFound.code);
    expect(await refusalOf(read(uuidv7()))).toBe(dockSlotErrors.dockSlotNotFound.code);
    expect(await refusalOf(slots.cancel(uuidv7()))).toBe(dockSlotErrors.dockSlotNotFound.code);
  });
});
