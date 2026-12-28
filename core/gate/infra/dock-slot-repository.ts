import { and, asc, eq, gt, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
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
  await tx.insert(gateDockSlot).values({
    ...stampInsert({ ...slot.stamp, version: 1 }),
    id,
    branchId: slot.branchId,
    ...slot.window,
    status: 'booked',
    bookedById: slot.bookedBy.id,
    bookedByName: slot.bookedBy.name,
  });
  await openSlotReceipts(tx, {
    branchId: slot.branchId,
    dockSlotId: id,
    expectedReceiptIds: slot.expectedReceiptIds,
    stamp: slot.stamp,
  });
  return id;
}

/** Writes the window of a booked slot in place. The caller holds the locks of the slot and its doors. */
export async function updateSlotWindow(
  tx: AppDatabase,
  slot: { dockSlotId: string; window: SlotWindow; stamp: WriteStamp },
): Promise<void> {
  await tx
    .update(gateDockSlot)
    .set({ ...slot.window, ...stampUpdate(slot.stamp) })
    .where(eq(gateDockSlot.id, slot.dockSlotId));
}

interface SlotReceipts {
  dockSlotId: string;
  expectedReceiptIds: readonly string[];
  stamp: WriteStamp;
}

/**
 * Books the slot for more expected receipts. One it named before gets its old row back. The rows are
 * written in receipt order, so two bookings of the same receipts never wait for each other.
 */
export async function openSlotReceipts(
  tx: AppDatabase,
  slot: SlotReceipts & { branchId: string },
): Promise<void> {
  const link = gateDockSlotExpectedReceipt;
  await tx
    .insert(link)
    .values(
      slot.expectedReceiptIds
        .map((expectedReceiptId) => ({
          ...stampInsert({ ...slot.stamp, version: 1 }),
          id: uuidv7(),
          branchId: slot.branchId,
          gateDockSlotId: slot.dockSlotId,
          expectedReceiptId,
        }))
        .sort((one, other) => one.expectedReceiptId.localeCompare(other.expectedReceiptId)),
    )
    .onConflictDoUpdate({
      target: [link.tenantId, link.gateDockSlotId, link.expectedReceiptId],
      set: { ...stampUpdate(slot.stamp), open: true, version: sql`${link.version} + 1` },
    });
}

/** Lets these expected receipts be booked again. Their rows stay as the history of the slot. */
export async function closeSlotReceipts(tx: AppDatabase, slot: SlotReceipts): Promise<void> {
  const link = gateDockSlotExpectedReceipt;
  await tx
    .update(link)
    .set({ ...stampUpdate(slot.stamp), open: false, version: sql`${link.version} + 1` })
    .where(
      and(
        eq(link.gateDockSlotId, slot.dockSlotId),
        inArray(link.expectedReceiptId, [...slot.expectedReceiptIds]),
      ),
    );
}

/** How a booked slot becomes history. */
type SlotEnding = { status: 'cancelled' } | { status: 'arrived'; arrivedVisitId: string };

/**
 * Ends booked slots and lets their expected receipts be booked again. The caller holds the slots'
 * locks. The slot and its links get one instant: `findReceiptsOfSlots` finds the receipts by it.
 */
export async function endSlots(
  tx: AppDatabase,
  slots: { dockSlotIds: readonly string[]; ending: SlotEnding; stamp: WriteStamp },
): Promise<void> {
  const link = gateDockSlotExpectedReceipt;
  const dockSlotIds = [...slots.dockSlotIds];
  await tx
    .update(gateDockSlot)
    .set({
      ...slots.ending,
      ...stampUpdate(slots.stamp),
      version: sql`${gateDockSlot.version} + 1`,
    })
    .where(and(inArray(gateDockSlot.id, dockSlotIds), eq(gateDockSlot.status, 'booked')));
  await tx
    .update(link)
    .set({ ...stampUpdate(slots.stamp), open: false, version: sql`${link.version} + 1` })
    .where(and(inArray(link.gateDockSlotId, dockSlotIds), link.open));
}

export type SlotRow = typeof gateDockSlot.$inferSelect;

export interface SlotTarget {
  branchId: string;
  dockSlotId: string;
}

const isSlotOfBranch = (target: SlotTarget) =>
  and(eq(gateDockSlot.branchId, target.branchId), eq(gateDockSlot.id, target.dockSlotId));

/** The slot of this branch; undefined when the id is unknown or of another branch. */
export async function findDockSlot(
  tx: AppDatabase,
  target: SlotTarget,
): Promise<SlotRow | undefined> {
  const [slot] = await tx.select().from(gateDockSlot).where(isSlotOfBranch(target));
  return slot;
}

/** The slot of this branch, held until the transaction ends. A door's lock is always taken before it. */
export async function lockDockSlot(
  tx: AppDatabase,
  target: SlotTarget,
): Promise<SlotRow | undefined> {
  const [slot] = await tx.select().from(gateDockSlot).where(isSlotOfBranch(target)).for('update');
  return slot;
}

/** The booked slots that name one of these expected receipts, held until the transaction ends. In id order, so two gate-ins never wait for each other. */
export function lockBookedSlotsOfReceipts(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<SlotRow[]> {
  const link = gateDockSlotExpectedReceipt;
  const slotIds = tx
    .select({ id: link.gateDockSlotId })
    .from(link)
    .where(and(inArray(link.expectedReceiptId, [...expectedReceiptIds]), link.open));
  return tx
    .select()
    .from(gateDockSlot)
    .where(and(inArray(gateDockSlot.id, slotIds), eq(gateDockSlot.status, 'booked')))
    .orderBy(asc(gateDockSlot.id))
    .for('update');
}

/** The booked slots of a door, earliest first. */
export function findBookedSlotsOfDoor(tx: AppDatabase, dockDoorId: string): Promise<SlotRow[]> {
  return tx
    .select()
    .from(gateDockSlot)
    .where(and(eq(gateDockSlot.dockDoorId, dockDoorId), eq(gateDockSlot.status, 'booked')))
    .orderBy(asc(gateDockSlot.slotDate), asc(gateDockSlot.startTime));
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

/** The booked slots of these doors of the branch on one date, earliest first. */
export function findBookedSlotsOfDate(
  tx: AppDatabase,
  wanted: { branchId: string; slotDate: string; dockDoorIds: readonly string[] },
): Promise<SlotRow[]> {
  return tx
    .select()
    .from(gateDockSlot)
    .where(
      and(
        eq(gateDockSlot.branchId, wanted.branchId),
        eq(gateDockSlot.slotDate, wanted.slotDate),
        inArray(gateDockSlot.dockDoorId, [...wanted.dockDoorIds]),
        eq(gateDockSlot.status, 'booked'),
      ),
    )
    .orderBy(asc(gateDockSlot.startTime));
}

export interface SlotLinkRow {
  gateDockSlotId: string;
  expectedReceiptId: string;
}

const linkColumns = {
  gateDockSlotId: gateDockSlotExpectedReceipt.gateDockSlotId,
  expectedReceiptId: gateDockSlotExpectedReceipt.expectedReceiptId,
};

/** The booked slots that name one of these expected receipts. One query. */
export function findOpenSlotLinks(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<SlotLinkRow[]> {
  return tx
    .select(linkColumns)
    .from(gateDockSlotExpectedReceipt)
    .where(
      and(
        inArray(gateDockSlotExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(gateDockSlotExpectedReceipt.open, true),
      ),
    );
}

/**
 * The expected receipts of these slots, whatever their status. A slot that is no longer booked has
 * no open link: its receipts are the ones closed together with it, not those a change took out before.
 */
export function findReceiptsOfSlots(
  tx: AppDatabase,
  dockSlotIds: readonly string[],
): Promise<SlotLinkRow[]> {
  const link = gateDockSlotExpectedReceipt;
  return tx
    .select(linkColumns)
    .from(link)
    .innerJoin(gateDockSlot, eq(gateDockSlot.id, link.gateDockSlotId))
    .where(
      and(
        inArray(link.gateDockSlotId, [...dockSlotIds]),
        or(
          link.open,
          and(ne(gateDockSlot.status, 'booked'), eq(link.updatedAt, gateDockSlot.updatedAt)),
        ),
      ),
    )
    .orderBy(asc(link.id));
}
