import { dockDoorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn } from '@loomtiq/write';
import { lockDockDoor, type DockDoorRow } from '../infra/dock-door-repository';
import { DOOR_ONE_VEHICLE_INDEX } from '../infra/schema';
import { insertVisitDoor, type NewVisitDoor } from '../infra/visit-door-repository';
import { DOCK_DOOR_FIELD, GateRefusal } from './refusal';

/** Takes the lock of a door a vehicle may be sent to: one of this branch that is switched on. */
export async function lockActiveDoor(
  tx: AppDatabase,
  target: { branchId: string; dockDoorId: string },
): Promise<DockDoorRow> {
  return requireActiveDoor(await lockDockDoor(tx, target), target.dockDoorId);
}

/** The door that was locked under this id, unless the branch has none or it is switched off. */
export function requireActiveDoor(door: DockDoorRow | undefined, dockDoorId: string): DockDoorRow {
  if (!door) {
    throw new GateRefusal(dockDoorErrors.dockDoorNotFound, DOCK_DOOR_FIELD, dockDoorId);
  }
  if (door.status !== 'active') {
    throw new GateRefusal(dockDoorErrors.dockDoorInactive, DOCK_DOOR_FIELD, door.code);
  }
  return door;
}

/** The locked door a gate-in names; null when the vehicle waits for one. */
export function lockNamedDoor(
  tx: AppDatabase,
  branchId: string,
  dockDoorId: string | undefined,
): Promise<DockDoorRow | null> {
  return dockDoorId === undefined
    ? Promise.resolve(null)
    : lockActiveDoor(tx, { branchId, dockDoorId });
}

/** Puts the vehicle on the door. The one-vehicle index decides whether the door is free. */
export async function putVehicleOnDoor(
  tx: AppDatabase,
  door: DockDoorRow,
  given: Omit<NewVisitDoor, 'dockDoorId'>,
): Promise<void> {
  try {
    await insertVisitDoor(tx, { ...given, dockDoorId: door.id });
  } catch (error) {
    if (isUniqueViolationOn(error, DOOR_ONE_VEHICLE_INDEX)) {
      throw new GateRefusal(dockDoorErrors.dockDoorOccupied, DOCK_DOOR_FIELD, door.code);
    }
    throw error;
  }
}
