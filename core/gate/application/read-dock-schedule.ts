import {
  dockScheduleQuerySchema,
  dockScheduleSchema,
  type DockSchedule,
  type expectedReceiptStatuses,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { slotLateness, type BranchClock } from '../domain/slot-lateness';
import { findDockDoors, type DockDoorRow } from '../infra/dock-door-repository';
import {
  findBookedSlotsOfDate,
  findReceiptsOfSlots,
  type SlotLinkRow,
  type SlotRow,
} from '../infra/dock-slot-repository';
import { findReceiptLinks } from '../infra/gate-visit-repository';
import { findVehiclesOnDoors, type VehicleOnDoorRow } from '../infra/visit-door-repository';
import type { ExpectedReceiptRecord, GatePorts } from './ports';
import { dockSlotOf } from './read-dock-slot';
import type { GateReadCaller } from './read-gate-visit';
import { parseReadQuery } from './read-query';
import { receiptRefOf } from './receipt-refs';

const VOIDED = 'voided' satisfies (typeof expectedReceiptStatuses)[number];

/** What the rows of the schedule are made of, for all its doors. */
interface DoorActivity {
  readonly vehicles: readonly VehicleOnDoorRow[];
  readonly slots: readonly SlotRow[];
  /** The expected receipts of the vehicles, by visit. */
  readonly visitLinks: Awaited<ReturnType<typeof findReceiptLinks>>;
  /** The expected receipts of the slots, by slot. */
  readonly slotLinks: readonly SlotLinkRow[];
  readonly receipts: ReadonlyMap<string, ExpectedReceiptRecord>;
}

/** What stands at these doors now and is booked at them on the date, with one port call for all receipts. */
async function readDoorActivity(
  tx: AppDatabase,
  ports: GatePorts,
  wanted: { branchId: string; slotDate: string; doors: readonly DockDoorRow[] },
): Promise<DoorActivity> {
  const { branchId, slotDate, doors } = wanted;
  const dockDoorIds = doors.map((door) => door.id);
  const vehicles = await findVehiclesOnDoors(tx, dockDoorIds);
  const slots = await findBookedSlotsOfDate(tx, { branchId, slotDate, dockDoorIds });
  const visitLinks = await findReceiptLinks(
    tx,
    vehicles.map((vehicle) => vehicle.gateVisitId),
  );
  const slotLinks = await findReceiptsOfSlots(
    tx,
    slots.map((slot) => slot.id),
  );
  const receipts = await ports.lookupExpectedReceipts(
    tx,
    [...visitLinks, ...slotLinks].map((link) => link.expectedReceiptId),
  );
  return { vehicles, slots, visitLinks, slotLinks, receipts };
}

function vehicleOnDoorOf(door: DockDoorRow, { vehicles, visitLinks, receipts }: DoorActivity) {
  const vehicle = vehicles.find((onDoor) => onDoor.dockDoorId === door.id);
  if (!vehicle) {
    return null;
  }
  return {
    gateVisitId: vehicle.gateVisitId,
    vehicleRef: vehicle.vehicleRef,
    expectedReceipts: visitLinks
      .filter((link) => link.gateVisitId === vehicle.gateVisitId)
      .map((link) => receiptRefOf(receipts, link.expectedReceiptId)),
    assignedAt: vehicle.assignedAt.toISOString(),
  };
}

/** The booked slots of the door. A slot whose every expected receipt is voided is left out: no vehicle will come. */
function slotsOf(door: DockDoorRow, activity: DoorActivity, clock: BranchClock | null) {
  const { slots, slotLinks, receipts } = activity;
  return slots
    .filter((slot) => slot.dockDoorId === door.id)
    .flatMap((slot) => {
      const receiptIds = slotLinks
        .filter((link) => link.gateDockSlotId === slot.id)
        .map((link) => link.expectedReceiptId);
      if (receiptIds.every((id) => receipts.get(id)?.status === VOIDED)) {
        return [];
      }
      const expectedReceipts = receiptIds.map((id) => receiptRefOf(receipts, id));
      return {
        slot: dockSlotOf(slot, { dockDoor: door, expectedReceipts }),
        ...slotLateness(slot, clock),
      };
    });
}

/** Every active door of the branch in code order, with the vehicle on it now and its booked slots of one date. */
export async function readDockSchedule(
  caller: GateReadCaller,
  branchId: string,
  query: unknown,
): Promise<DockSchedule> {
  const { slotDate, dockDoorId } = parseReadQuery(dockScheduleQuerySchema, query);
  const clock = (await caller.branchClockOf?.(branchId)) ?? null;
  const asOf = clock === null ? null : (caller.now?.() ?? new Date()).toISOString();
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const doors = await findDockDoors(tx, { branchId, status: 'active', dockDoorId });
    const activity = await readDoorActivity(tx, caller.ports, { branchId, slotDate, doors });
    return dockScheduleSchema.parse({
      slotDate,
      asOf,
      doors: doors.map((door) => ({
        dockDoor: door,
        vehicleOnDoor: vehicleOnDoorOf(door, activity),
        slots: slotsOf(door, activity, clock),
      })),
    });
  });
}
