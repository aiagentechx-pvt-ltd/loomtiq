import { dockSlotErrors, type expectedReceiptStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn, type AuditedRow } from '@loomtiq/write';
import {
  findBookedSlotsOverlapping,
  findReceiptsOfSlots,
  lockDockSlot,
  type SlotRow,
  type SlotTarget,
  type SlotWindow,
} from '../infra/dock-slot-repository';
import { OPEN_SLOT_FOR_RECEIPT_INDEX } from '../infra/schema';
import type { GateCommandOptions } from './gate-in';
import { changedByAnother, DOCK_SLOT_FIELD, EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';

const VOIDED = 'voided' satisfies (typeof expectedReceiptStatuses)[number];

/**
 * These slots without the ones whose expected receipts are all voided. No vehicle will come for such
 * a slot and the schedule does not show it, so it holds neither its window nor its door.
 */
export async function slotsStillExpected(
  options: GateCommandOptions,
  tx: AppDatabase,
  slots: readonly SlotRow[],
): Promise<SlotRow[]> {
  if (slots.length === 0) {
    return [];
  }
  const links = await findReceiptsOfSlots(
    tx,
    slots.map((slot) => slot.id),
  );
  const receipts = await options.ports.lookupExpectedReceipts(
    tx,
    links.map((link) => link.expectedReceiptId),
  );
  const expectedLinks = links.filter(
    (link) => receipts.get(link.expectedReceiptId)?.status !== VOIDED,
  );
  return slots.filter((slot) => expectedLinks.some((link) => link.gateDockSlotId === slot.id));
}

/** Refuses a window that another booked slot of the door overlaps. The caller holds the door's lock. */
export async function assertWindowFree(
  options: GateCommandOptions,
  tx: AppDatabase,
  wanted: { window: SlotWindow; exceptSlotId?: string },
): Promise<void> {
  const overlapping = await findBookedSlotsOverlapping(tx, {
    branchId: options.branchId,
    ...wanted,
  });
  const [other] = await slotsStillExpected(options, tx, overlapping);
  if (other) {
    throw new GateRefusal(
      dockSlotErrors.dockSlotOverlap,
      'startTime',
      `${other.startTime} to ${other.endTime}`,
    );
  }
}

/** Two people can book one expected receipt at once, so the open-slot index decides which slot it is in. */
export async function saveOrRefuseSlottedReceipt<T>(
  expectedReceiptIds: readonly string[],
  save: () => Promise<T>,
): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (isUniqueViolationOn(error, OPEN_SLOT_FOR_RECEIPT_INDEX)) {
      throw new GateRefusal(
        dockSlotErrors.expectedReceiptHasOpenSlot,
        EXPECTED_RECEIPT_FIELD,
        expectedReceiptIds.join(', '),
      );
    }
    throw error;
  }
}

/** Holds a slot that may still change: booked, and at the version the caller read. */
export async function lockBookedSlot(
  tx: AppDatabase,
  target: SlotTarget & { expectedVersion: number },
): Promise<SlotRow> {
  const slot = await lockDockSlot(tx, target);
  if (!slot) {
    throw new GateRefusal(dockSlotErrors.dockSlotNotFound, DOCK_SLOT_FIELD, target.dockSlotId);
  }
  if (slot.status !== 'booked') {
    throw new GateRefusal(dockSlotErrors.dockSlotNotOpen, DOCK_SLOT_FIELD, slot.status);
  }
  if (slot.version !== target.expectedVersion) {
    const { id, dockDoorId, slotDate, startTime, endTime, version } = slot;
    throw changedByAnother(slot, { id, dockDoorId, slotDate, startTime, endTime, version });
  }
  return slot;
}

/** What the audit trail says about a booked slot. */
export interface AuditedSlot {
  doorCode: string;
  window: Omit<SlotWindow, 'dockDoorId'>;
  expectedReceiptIds: readonly string[];
}

/** The audit row of a slot that is booked, or changed when `before` is given. */
export function slotAuditRow(
  target: SlotTarget,
  after: AuditedSlot,
  before?: AuditedSlot,
): AuditedRow {
  const changeOf = (field: string, valueOf: (slot: AuditedSlot) => string | string[]) =>
    before === undefined
      ? { field, after: valueOf(after) }
      : { field, before: valueOf(before), after: valueOf(after) };
  return {
    entity: 'gate_dock_slot',
    entityId: target.dockSlotId,
    action: before === undefined ? 'insert' : 'update',
    branchId: target.branchId,
    fields: [
      changeOf('dock_door', (slot) => slot.doorCode),
      changeOf('slot_date', (slot) => slot.window.slotDate),
      changeOf('start_time', (slot) => slot.window.startTime),
      changeOf('end_time', (slot) => slot.window.endTime),
      changeOf('expected_receipt_ids', (slot) => [...slot.expectedReceiptIds]),
    ],
  };
}
