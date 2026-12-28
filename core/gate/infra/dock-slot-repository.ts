import { and, asc, eq, gt, inArray, lt, ne } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { gateDockSlot, gateDockSlotExpectedReceipt } from './schema';

/** A door and a time window of one business date, in the branch's own time. */
export interface SlotWindow {
  dockDoorId: string;
  slotDate: string;
  startTime: string;
  endTime: string;
}

export interface NewDockSlot {
  branchId: string;
  window: SlotWindow;
  expectedReceiptIds: readonly string[];
  bookedBy: { id: string; name: string };
  stamp: WriteStamp;
}

/** Writes a booked slot and one open link per expected receipt. The caller holds the door's lock. Returns the slot id. */
export async function insertDockSlot(tx: AppDatabase, slot: NewDockSlot): Promise<string> {
  const id = uuidv7();
  const stamp = stampInsert({ ...slot.stamp, version: 1 });
  await tx.insert(gateDockSlot).values({
    ...stamp,
    id,
    branchId: slot.branchId,
    ...slot.window,
    status: 'booked',
    bookedById: slot.bookedBy.id,
    bookedByName: slot.bookedBy.name,
  });
  await tx.insert(gateDockSlotExpectedReceipt).values(
    slot.expectedReceiptIds.map((expectedReceiptId) => ({
      ...stamp,
      id: uuidv7(),
      branchId: slot.branchId,
      gateDockSlotId: id,
      expectedReceiptId,
    })),
  );
  return id;
}

export type SlotRow = typeof gateDockSlot.$inferSelect;

export async function findDockSlotById(tx: AppDatabase, id: string): Promise<SlotRow | undefined> {
  const [row] = await tx.select().from(gateDockSlot).where(eq(gateDockSlot.id, id));
  return row;
}

/** The booked slots of the door and date whose window overlaps this one. Windows that only touch do not overlap. */
export function findBookedSlotsOverlapping(
  tx: AppDatabase,
  wanted: { branchId: string; window: SlotWindow; exceptSlotId?: string },
): Promise<SlotRow[]> {
  const { window } = wanted;
  return tx
    .select()
    .from(gateDockSlot)
    .where(
      and(
        eq(gateDockSlot.branchId, wanted.branchId),
        eq(gateDockSlot.slotDate, window.slotDate),
        eq(gateDockSlot.dockDoorId, window.dockDoorId),
        eq(gateDockSlot.status, 'booked'),
        lt(gateDockSlot.startTime, window.endTime),
        gt(gateDockSlot.endTime, window.startTime),
        wanted.exceptSlotId === undefined ? undefined : ne(gateDockSlot.id, wanted.exceptSlotId),
      ),
    )
    .orderBy(asc(gateDockSlot.startTime));
}

export interface OpenSlotLinkRow {
  gateDockSlotId: string;
  expectedReceiptId: string;
}

/** The booked slots that name one of these expected receipts. One query. */
export function findOpenSlotLinks(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<OpenSlotLinkRow[]> {
  return tx
    .select({
      gateDockSlotId: gateDockSlotExpectedReceipt.gateDockSlotId,
      expectedReceiptId: gateDockSlotExpectedReceipt.expectedReceiptId,
    })
    .from(gateDockSlotExpectedReceipt)
    .where(
      and(
        inArray(gateDockSlotExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(gateDockSlotExpectedReceipt.open, true),
      ),
    );
}
