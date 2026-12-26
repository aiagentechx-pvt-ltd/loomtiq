import { dockDoorsQuerySchema, dockDoorsSchema, type DockDoors } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { findDockDoors } from '../infra/dock-door-repository';
import { findVehiclesOnDoors } from '../infra/visit-door-repository';
import type { GateReadCaller } from './read-gate-visit';
import { parseReadQuery } from './read-query';

/** The doors of the branch in code order, each with the vehicle on it now. Two queries for the list. */
export function readDockDoors(
  caller: GateReadCaller,
  branchId: string,
  query: unknown,
): Promise<DockDoors> {
  const { status: wantedStatus } = parseReadQuery(dockDoorsQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const doors = await findDockDoors(tx, { branchId, status: wantedStatus });
    const vehicles = await findVehiclesOnDoors(
      tx,
      doors.map((door) => door.id),
    );
    const vehicleByDoor = new Map(vehicles.map((vehicle) => [vehicle.dockDoorId, vehicle]));
    return dockDoorsSchema.parse({
      rows: doors.map(({ id, code, name, status, version }) => {
        const vehicle = vehicleByDoor.get(id);
        return {
          id,
          code,
          name,
          status,
          version,
          vehicleOnDoor: vehicle
            ? { gateVisitId: vehicle.gateVisitId, vehicleRef: vehicle.vehicleRef }
            : null,
        };
      }),
      total: doors.length,
    });
  });
}
