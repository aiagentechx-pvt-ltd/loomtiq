import { dockDoorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findBookedSlotsOfDoor } from '../infra/dock-slot-repository';
import { findVehiclesOnDoors } from '../infra/visit-door-repository';
import { slotsStillExpected } from './dock-slot-checks';
import type { GateCommandOptions } from './gate-in';
import { DOCK_DOOR_FIELD, GateRefusal } from './refusal';

/** Refuses to switch off a door with a vehicle on it or a booked slot. The caller holds the door's lock. */
export async function assertDoorNotInUse(
  options: GateCommandOptions,
  tx: AppDatabase,
  dockDoorId: string,
): Promise<void> {
  const [vehicle] = await findVehiclesOnDoors(tx, [dockDoorId]);
  if (vehicle) {
    throw new GateRefusal(dockDoorErrors.dockDoorInUse, DOCK_DOOR_FIELD, vehicle.vehicleRef);
  }
  const booked = await findBookedSlotsOfDoor(tx, dockDoorId);
  const [slot] = await slotsStillExpected(options, tx, booked);
  if (slot) {
    const { slotDate, startTime, endTime } = slot;
    throw new GateRefusal(
      dockDoorErrors.dockDoorInUse,
      DOCK_DOOR_FIELD,
      `${slotDate} ${startTime} to ${endTime}`,
    );
  }
}
