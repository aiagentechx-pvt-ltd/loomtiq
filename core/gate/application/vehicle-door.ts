import { dockDoorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn } from '@loomtiq/write';
import { lockDockDoor, type DockDoorRow } from '../infra/dock-door-repository';
import { DOOR_ONE_VEHICLE_INDEX } from '../infra/schema';
import {
  findVehiclesOnDoors,
  insertVisitDoor,
  type NewVisitDoor,
} from '../infra/visit-door-repository';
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

/**
 * Puts the vehicle on the door, or refuses when another one is on it. The caller holds the door's
 * lock, so the read is enough; the one-vehicle index stays the last guard.
 */
export async function putVehicleOnDoor(
  tx: AppDatabase,
  door: DockDoorRow,
  given: NewVisitDoor,
): Promise<void> {
  const occupied = new GateRefusal(dockDoorErrors.dockDoorOccupied, DOCK_DOOR_FIELD, door.code);
  const [otherVehicle] = await findVehiclesOnDoors(tx, [door.id]);
  if (otherVehicle) {
    throw occupied;
  }
  try {
    await insertVisitDoor(tx, given);
  } catch (error) {
    throw isUniqueViolationOn(error, DOOR_ONE_VEHICLE_INDEX) ? occupied : error;
  }
}
