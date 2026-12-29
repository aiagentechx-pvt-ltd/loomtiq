import { and, asc, eq, inArray } from 'drizzle-orm';
import type { DockDoorStatus } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { gateDockDoor } from './schema';

export interface DockDoorValues {
  code: string;
  name: string;
  status: DockDoorStatus;
}

export interface DockDoorRow extends DockDoorValues {
  id: string;
  branchId: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

const doorColumns = {
  id: gateDockDoor.id,
  branchId: gateDockDoor.branchId,
  version: gateDockDoor.version,
  updatedAt: gateDockDoor.updatedAt,
  updatedBy: gateDockDoor.updatedBy,
  code: gateDockDoor.code,
  name: gateDockDoor.name,
  status: gateDockDoor.status,
};

/** Stores a new door of the branch at version 1. Returns its id. */
export async function insertDockDoor(
  tx: AppDatabase,
  door: { branchId: string; values: DockDoorValues; stamp: WriteStamp },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(gateDockDoor).values({
    ...stampInsert({ ...door.stamp, version: 1 }),
    id,
    branchId: door.branchId,
    ...door.values,
  });
  return id;
}

/**
 * The door of this branch, held until the transaction ends; undefined when the id is unknown or of
 * another branch. Every command that puts a vehicle or a slot on a door, or switches the door off,
 * takes this lock first, so they take turns.
 */
export async function lockDockDoor(
  tx: AppDatabase,
  target: { branchId: string; dockDoorId: string },
): Promise<DockDoorRow | undefined> {
  const [door] = await tx
    .select(doorColumns)
    .from(gateDockDoor)
    .where(and(eq(gateDockDoor.branchId, target.branchId), eq(gateDockDoor.id, target.dockDoorId)))
    .for('update');
  return door;
}

/** These doors of the branch, each held as `lockDockDoor` holds one. Always in id order, so two commands never wait for each other. */
export function lockDockDoors(
  tx: AppDatabase,
  target: { branchId: string; dockDoorIds: readonly string[] },
): Promise<DockDoorRow[]> {
  return tx
    .select(doorColumns)
    .from(gateDockDoor)
    .where(
      and(
        eq(gateDockDoor.branchId, target.branchId),
        inArray(gateDockDoor.id, [...target.dockDoorIds]),
      ),
    )
    .orderBy(asc(gateDockDoor.id))
    .for('update');
}

/** Writes the door in place. The caller holds its lock and has compared the version. */
export async function updateDockDoor(
  tx: AppDatabase,
  door: { dockDoorId: string; values: DockDoorValues; stamp: WriteStamp },
): Promise<void> {
  await tx
    .update(gateDockDoor)
    .set({ ...door.values, ...stampUpdate(door.stamp) })
    .where(eq(gateDockDoor.id, door.dockDoorId));
}

/** The doors of the branch in code order; of one status, or one door, when it is given. */
export function findDockDoors(
  tx: AppDatabase,
  wanted: {
    branchId: string;
    status?: DockDoorStatus | undefined;
    dockDoorId?: string | undefined;
  },
): Promise<DockDoorRow[]> {
  return tx
    .select(doorColumns)
    .from(gateDockDoor)
    .where(
      and(
        eq(gateDockDoor.branchId, wanted.branchId),
        wanted.status === undefined ? undefined : eq(gateDockDoor.status, wanted.status),
        wanted.dockDoorId === undefined ? undefined : eq(gateDockDoor.id, wanted.dockDoorId),
      ),
    )
    .orderBy(asc(gateDockDoor.code), asc(gateDockDoor.id));
}
