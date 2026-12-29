import { dockDoorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findVehiclesOnDoors } from '../infra/visit-door-repository';
import { DOCK_DOOR_FIELD, GateRefusal } from './refusal';

/** Refuses to switch off a door with a vehicle on it. The caller holds the door's lock. */
export async function assertDoorNotInUse(tx: AppDatabase, dockDoorId: string): Promise<void> {
  const [vehicle] = await findVehiclesOnDoors(tx, [dockDoorId]);
  if (vehicle) {
    throw new GateRefusal(dockDoorErrors.dockDoorInUse, DOCK_DOOR_FIELD, vehicle.vehicleRef);
  }
}
