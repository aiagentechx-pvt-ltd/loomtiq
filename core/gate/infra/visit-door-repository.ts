import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { gateDockDoor, gateVisit, gateVisitDoor } from './schema';

export interface NewVisitDoor {
  branchId: string;
  gateVisitId: string;
  dockDoorId: string;
  assignedBy: { id: string; name: string };
  /** Its instant is the assignment's. */
  stamp: WriteStamp;
}

/** Puts the vehicle on the door. The caller holds the door's lock and has cleared the visit's old door. */
export async function insertVisitDoor(tx: AppDatabase, given: NewVisitDoor): Promise<void> {
  await tx.insert(gateVisitDoor).values({
    ...stampInsert({ ...given.stamp, version: 1 }),
    id: uuidv7(),
    branchId: given.branchId,
    gateVisitId: given.gateVisitId,
    dockDoorId: given.dockDoorId,
    assignedById: given.assignedBy.id,
    assignedByName: given.assignedBy.name,
    assignedAt: given.stamp.at,
  });
}

/** Frees the doors these visits are on. The rows stay as the history of their doors. */
export async function clearDoorOfVisits(
  tx: AppDatabase,
  target: { gateVisitIds: readonly string[]; stamp: WriteStamp },
): Promise<void> {
  await tx
    .update(gateVisitDoor)
    .set({
      ...stampUpdate(target.stamp),
      onDoor: false,
      version: sql`${gateVisitDoor.version} + 1`,
    })
    .where(
      and(
        inArray(gateVisitDoor.gateVisitId, [...target.gateVisitIds]),
        eq(gateVisitDoor.onDoor, true),
      ),
    );
}

export interface DoorOfVisitRow {
  gateVisitId: string;
  dockDoorId: string;
  code: string;
  name: string;
  assignedAt: Date;
  onDoor: boolean;
}

/**
 * Every door these visits were given: the one the vehicle is on, then the newest. One query. The id
 * gives the order, because it is made at the insert; `assignedAt` is stamped before a command waits.
 */
export function findDoorsOfVisits(
  tx: AppDatabase,
  gateVisitIds: readonly string[],
): Promise<DoorOfVisitRow[]> {
  return tx
    .select({
      gateVisitId: gateVisitDoor.gateVisitId,
      dockDoorId: gateDockDoor.id,
      code: gateDockDoor.code,
      name: gateDockDoor.name,
      assignedAt: gateVisitDoor.assignedAt,
      onDoor: gateVisitDoor.onDoor,
    })
    .from(gateVisitDoor)
    .innerJoin(
      gateDockDoor,
      and(
        eq(gateDockDoor.tenantId, gateVisitDoor.tenantId),
        eq(gateDockDoor.id, gateVisitDoor.dockDoorId),
      ),
    )
    .where(inArray(gateVisitDoor.gateVisitId, [...gateVisitIds]))
    .orderBy(desc(gateVisitDoor.onDoor), desc(gateVisitDoor.id));
}

export interface VehicleOnDoorRow {
  dockDoorId: string;
  gateVisitId: string;
  vehicleRef: string;
  assignedAt: Date;
}

/** The vehicle on each of these doors now. A free door has no row. One query. */
export function findVehiclesOnDoors(
  tx: AppDatabase,
  dockDoorIds: readonly string[],
): Promise<VehicleOnDoorRow[]> {
  return tx
    .select({
      dockDoorId: gateVisitDoor.dockDoorId,
      gateVisitId: gateVisit.id,
      vehicleRef: gateVisit.vehicleRef,
      assignedAt: gateVisitDoor.assignedAt,
    })
    .from(gateVisitDoor)
    .innerJoin(
      gateVisit,
      and(
        eq(gateVisit.tenantId, gateVisitDoor.tenantId),
        eq(gateVisit.id, gateVisitDoor.gateVisitId),
      ),
    )
    .where(
      and(inArray(gateVisitDoor.dockDoorId, [...dockDoorIds]), eq(gateVisitDoor.onDoor, true)),
    );
}
