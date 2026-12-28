import { dockScheduleSchema, dockSlotSchema } from '../src/gate-dock-slot';
import {
  bookDockSlotSchema,
  cancelDockSlotSchema,
  changeDockSlotSchema,
  dockSlotErrors,
} from '../src/gate-dock-slot-commands';

const idAt = (index: number) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
const idsOf = (count: number) => Array.from({ length: count }, (_, index) => idAt(index + 100));

const booking = {
  commandId: idAt(1),
  businessDate: '2026-12-26',
  dockDoorId: idAt(2),
  slotDate: '2026-12-27',
  startTime: '09:00',
  endTime: '09:30',
  expectedReceiptIds: [idAt(3)],
};
const dockDoor = { id: idAt(2), code: 'DOCK-1', name: 'Dock 1' };
const slot = {
  id: idAt(4),
  dockDoor,
  slotDate: '2026-12-27',
  startTime: '09:00',
  endTime: '09:30',
  expectedReceipts: [{ id: idAt(3), number: 'ER-1' }],
  status: 'booked',
  version: 1,
  bookedBy: { id: idAt(5), name: 'Clerk' },
  bookedAt: '2026-12-26T04:00:00.000Z',
};

function pathsOf(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}
const failedPaths = (fields: object) =>
  pathsOf(bookDockSlotSchema.safeParse({ ...booking, ...fields }));

const scheduleOf = (slots: object[]) =>
  dockScheduleSchema.safeParse({
    slotDate: '2026-12-27',
    asOf: '2026-12-27T04:00:00.000Z',
    doors: [{ dockDoor, vehicleOnDoor: null, slots }],
  });

describe('dock slot contract', () => {
  it('#2027 TC1 takes one to ten expected receipts, each once', () => {
    expect(failedPaths({ expectedReceiptIds: idsOf(1) })).toEqual([]);
    expect(failedPaths({ expectedReceiptIds: idsOf(10) })).toEqual([]);
    for (const expectedReceiptIds of [[], idsOf(11), [idAt(3), idAt(3)]]) {
      expect(failedPaths({ expectedReceiptIds })).toEqual(['expectedReceiptIds']);
    }
  });

  it('#2027 TC2 refuses an end that is not after the start', () => {
    expect(failedPaths({ endTime: '09:30' })).toEqual([]);
    expect(failedPaths({ endTime: '09:00' })).toEqual(['endTime']);
    expect(failedPaths({ endTime: '08:30' })).toEqual(['endTime']);
  });

  it('#2027 TC3 refuses a time that is not HH:MM on a 24-hour clock', () => {
    for (const startTime of ['9:00', '24:00', '09:60']) {
      expect(failedPaths({ startTime }), startTime).toContain('startTime');
    }
  });

  it('#2027 TC4 refuses a change or a cancel without the version read', () => {
    const change = { ...booking, dockSlotId: idAt(4) };
    expect(changeDockSlotSchema.safeParse({ ...change, expectedVersion: 1 }).success).toBe(true);
    expect(pathsOf(changeDockSlotSchema.safeParse(change))).toEqual(['expectedVersion']);
    expect(pathsOf(cancelDockSlotSchema.safeParse(change))).toEqual(['expectedVersion']);
  });

  it('#2027 TC5 reads a door with no vehicle and no slot', () => {
    expect(scheduleOf([]).success).toBe(true);
  });

  it('#2027 TC6 reads a late slot without minutes, and refuses minutes on one that is not late', () => {
    expect(scheduleOf([{ slot, late: true, lateMinutes: null }]).success).toBe(true);
    expect(scheduleOf([{ slot, late: true, lateMinutes: 65 }]).success).toBe(true);
    expect(pathsOf(scheduleOf([{ slot, late: false, lateMinutes: 5 }]))).toEqual([
      'doors.0.slots.0.lateMinutes',
    ]);
  });

  it('#2027 TC7 refuses an unknown slot status', () => {
    expect(dockSlotSchema.safeParse(slot).success).toBe(true);
    expect(dockSlotSchema.safeParse({ ...slot, status: 'late' }).success).toBe(false);
  });

  it('#2027 exports the four error codes', () => {
    expect(Object.values(dockSlotErrors).map((error) => error.code)).toEqual([
      'dock_slot_not_found',
      'dock_slot_not_open',
      'dock_slot_overlap',
      'expected_receipt_has_open_slot',
    ]);
  });
});
