import { describe, expect, it } from 'vitest';
import {
  dockDoorErrors,
  dockSlotErrors,
  gateCommandErrors,
  recordGateInSchema,
  type BookDockSlotInput,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import {
  gateSampleIds,
  gateSampleScheduleDate,
  heldReceiptChoice,
  slotReceiptChoices,
} from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

const { visit, expectedReceipt, dockDoor, dockDoorOther, dockDoorThird, bookedSlot, lateSlot } =
  gateSampleIds;
const [bookedReceipt] = slotReceiptChoices;
const envelope = () => ({ commandId: newCommandId(), businessDate: gateSampleScheduleDate });
const refusedWith = (error: { code: string }) => ({ ok: false, failure: { code: error.code } });

/** The sample schedule, read at this time of its day. */
function apiAt(time: string): MemoryGateApi {
  const now = () => new Date(`${gateSampleScheduleDate}T${time}:00.000Z`);
  return new MemoryGateApi({ withSampleSchedule: true, now });
}

/** Door 2 from 09:00 to 10:00 for a receipt without a slot. */
function booking(changes: Partial<BookDockSlotInput> = {}): BookDockSlotInput {
  return {
    ...envelope(),
    dockDoorId: dockDoorOther,
    slotDate: gateSampleScheduleDate,
    startTime: '09:00',
    endTime: '10:00',
    expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
    ...changes,
  };
}

/** The slots of a door on the sample date. */
async function slotsOf(api: MemoryGateApi, dockDoorId: string) {
  const { doors } = await api.dockSchedule({ slotDate: gateSampleScheduleDate, dockDoorId });
  return doors[0]?.slots ?? [];
}

describe('dock slots of the memory gate api', () => {
  it('#2034 TC4 refuses a window that overlaps another slot of the door, and takes one that touches', async () => {
    const api = apiAt('08:00');
    expect(await api.bookDockSlot(booking({ startTime: '14:00', endTime: '15:00' }))).toMatchObject(
      refusedWith(dockSlotErrors.dockSlotOverlap),
    );

    expect(await api.bookDockSlot(booking({ startTime: '14:30', endTime: '15:00' }))).toMatchObject(
      { ok: true, slot: { status: 'booked', version: 1 } },
    );
    expect((await slotsOf(api, dockDoorOther)).map(({ slot }) => slot.startTime)).toEqual([
      '13:00',
      '14:30',
    ]);
  });

  it('#2034 TC5 takes the slot off the schedule when one of its receipts comes in', async () => {
    const api = apiAt('08:00');
    await api.recordGateIn(
      recordGateInSchema.parse({
        ...envelope(),
        vehicleRef: 'TRK-9001',
        driverName: 'Asha',
        expectedReceiptIds: [bookedReceipt.expectedReceiptId],
      }),
    );

    expect(await slotsOf(api, dockDoorOther)).toEqual([]);
    expect(await api.dockSlot(bookedSlot)).toMatchObject({ status: 'arrived', version: 2 });
  });

  it.each([
    { time: '10:05', late: true, lateMinutes: 65 },
    { time: '09:00', late: true, lateMinutes: 0 },
    { time: '08:59', late: false, lateMinutes: null },
  ])('#2034 TC6 reads a slot of 09:00 at $time', async ({ time, late, lateMinutes }) => {
    const [scheduled] = await slotsOf(apiAt(time), dockDoorThird);

    expect(scheduled).toMatchObject({ late, lateMinutes });
  });

  it('#2034 TC6 gives no late minutes for a slot of an earlier date', async () => {
    const api = new MemoryGateApi({
      withSampleSchedule: true,
      now: () => new Date('2026-12-02T10:05:00.000Z'),
    });

    expect((await slotsOf(api, dockDoorThird))[0]).toMatchObject({ late: true, lateMinutes: null });
  });

  it('#2034 TC7 has a vehicle, a booked slot and a late slot in the sample', async () => {
    const { doors, asOf } = await apiAt('10:00').dockSchedule({ slotDate: gateSampleScheduleDate });

    expect(asOf).toBe('2026-12-01T10:00:00.000Z');
    expect(
      doors.map((door) => ({
        code: door.dockDoor.code,
        vehicle: door.vehicleOnDoor?.vehicleRef ?? null,
        late: door.slots.map((slot) => slot.late),
      })),
    ).toEqual([
      { code: 'DOCK-1', vehicle: 'TRK-4471', late: [] },
      { code: 'DOCK-2', vehicle: null, late: [false] },
      { code: 'DOCK-3', vehicle: null, late: [true] },
    ]);
  });

  it('#2034 refuses a receipt with a slot, one on site, an unknown one and an unknown door', async () => {
    const api = apiAt('08:00');
    const bookFor = (id: string) => api.bookDockSlot(booking({ expectedReceiptIds: [id] }));

    expect(await bookFor(bookedReceipt.expectedReceiptId)).toMatchObject(
      refusedWith(dockSlotErrors.expectedReceiptHasOpenSlot),
    );
    expect(await bookFor(expectedReceipt)).toMatchObject(
      refusedWith(gateCommandErrors.expectedReceiptOnSite),
    );
    expect(await bookFor(newCommandId())).toMatchObject(
      refusedWith(gateCommandErrors.expectedReceiptNotFound),
    );
    expect(await api.bookDockSlot(booking({ dockDoorId: newCommandId() }))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorNotFound),
    );
  });

  it('#2034 books a door with a vehicle on it, because a slot is a plan', async () => {
    expect(await apiAt('08:00').bookDockSlot(booking({ dockDoorId: dockDoor }))).toMatchObject({
      ok: true,
    });
  });

  it('#2034 changes a slot at its version, also inside its own old window', async () => {
    const api = apiAt('08:00');
    const change = {
      ...booking({ startTime: '13:30', endTime: '15:00' }),
      expectedReceiptIds: [bookedReceipt.expectedReceiptId],
      dockSlotId: bookedSlot,
      expectedVersion: 1,
    };
    expect(await api.changeDockSlot(change)).toMatchObject({ ok: true, slot: { version: 2 } });
    expect(await api.dockSlot(bookedSlot)).toMatchObject({ startTime: '13:30', endTime: '15:00' });

    expect(await api.changeDockSlot({ ...change, ...envelope() })).toMatchObject(
      refusedWith({ code: 'WRITE-003' }),
    );
  });

  it('#2034 cancels a slot, after which its receipt can be booked and it cannot change', async () => {
    const api = apiAt('08:00');
    const cancel = { ...envelope(), dockSlotId: bookedSlot, expectedVersion: 1 };
    expect(await api.cancelDockSlot(cancel)).toMatchObject({
      ok: true,
      slot: { status: 'cancelled', version: 2 },
    });

    expect(
      await api.bookDockSlot(booking({ expectedReceiptIds: [bookedReceipt.expectedReceiptId] })),
    ).toMatchObject({ ok: true });
    expect(
      await api.cancelDockSlot({ ...envelope(), dockSlotId: bookedSlot, expectedVersion: 2 }),
    ).toMatchObject(refusedWith(dockSlotErrors.dockSlotNotOpen));
  });

  it('#2034 answers the same booking once', async () => {
    const api = apiAt('08:00');
    const command = booking();
    const first = await api.bookDockSlot(command);

    expect(await api.bookDockSlot(command)).toEqual(first);
    expect(await slotsOf(api, dockDoorOther)).toHaveLength(2);
  });

  it('#2034 keeps a door in use while it has a booked slot', async () => {
    const api = apiAt('08:00');
    const switchOff = () =>
      api.saveDockDoor({
        ...envelope(),
        dockDoorId: dockDoorThird,
        expectedVersion: 1,
        code: 'DOCK-3',
        name: 'Dock 3',
        status: 'inactive',
      });
    expect(await switchOff()).toMatchObject(refusedWith(dockDoorErrors.dockDoorInUse));

    await api.cancelDockSlot({ ...envelope(), dockSlotId: lateSlot, expectedVersion: 1 });
    expect(await switchOff()).toMatchObject({ ok: true });
  });

  it('#2034 shows a renamed door by its new name on its slot', async () => {
    const api = apiAt('08:00');
    await api.saveDockDoor({
      ...envelope(),
      dockDoorId: dockDoorOther,
      expectedVersion: 1,
      code: 'DOCK-2',
      name: 'North dock',
      status: 'active',
    });

    expect((await api.dockSlot(bookedSlot))?.dockDoor.name).toBe('North dock');
    expect((await slotsOf(api, dockDoorOther))[0]?.slot.dockDoor.name).toBe('North dock');
  });

  it('#2034 knows no slot by another id', async () => {
    expect(await apiAt('08:00').dockSlot(visit)).toBeNull();
  });
});
