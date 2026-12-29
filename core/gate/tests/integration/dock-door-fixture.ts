import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { WriteError, type WriteStamp } from '@loomtiq/write';
import type { GateReadCaller } from '../../application/read-gate-visit';
import { updateDockDoor } from '../../infra/dock-door-repository';
import { clearDoorOfVisits, insertVisitDoor } from '../../infra/visit-door-repository';
import { database, home, storeVisit } from './gate-fixture';

/** Long enough for a second transaction to reach the lock the first one holds. */
export const TIME_TO_ASK_FOR_THE_LOCK_MS = 300;

export const stampOf = (user: SeededUser): WriteStamp => ({
  tenantId: user.tenantId,
  actorId: user.id,
  at: new Date(),
  version: 1,
});

/** Puts a vehicle on a door, the way the commands do once they hold the door's lock. */
export async function giveDoorIn(
  tx: AppDatabase,
  given: {
    gateVisitId: string;
    dockDoorId: string;
    branchId?: string | undefined;
    user?: SeededUser;
  },
): Promise<void> {
  const { user = home().user, branchId = home().branch.id } = given;
  await insertVisitDoor(tx, {
    branchId,
    gateVisitId: given.gateVisitId,
    dockDoorId: given.dockDoorId,
    assignedBy: { id: user.id, name: user.email },
    stamp: stampOf(user),
  });
}

/** A vehicle that came in now, on site at a branch the test chooses. */
export const vehicleOnSite = (branchId: string = home().branch.id): Promise<string> =>
  storeVisit(home().user, { branchId, gateInAt: new Date(), expectedReceiptIds: [uuidv7()] });

export const giveDoor = (gateVisitId: string, dockDoorId: string, branchId?: string) =>
  asUser(database, home().user, (tx) => giveDoorIn(tx, { gateVisitId, dockDoorId, branchId }));

/** The vehicle leaves its door, which is free from then on. */
export const leaveDoor = (gateVisitId: string) =>
  asUser(database, home().user, (tx) =>
    clearDoorOfVisits(tx, { gateVisitIds: [gateVisitId], stamp: stampOf(home().user) }),
  );

export const switchDoorOff = (dockDoorId: string, code = 'DOCK-1') =>
  asUser(database, home().user, (tx) =>
    updateDockDoor(tx, {
      dockDoorId,
      values: { code, name: code, status: 'inactive' },
      stamp: { ...stampOf(home().user), version: 2 },
    }),
  );

/** Who reads the doors: the home user, in a host that knows no expected receipt. */
export function doorReader(): GateReadCaller {
  const { user } = home();
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: () => Promise.resolve(new Map()) },
  };
}

/** The code of the refusal, or `done` when nothing was refused; any other failure is a test failure. */
export async function refusalOf(command: Promise<unknown>): Promise<string> {
  try {
    await command;
    return 'done';
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
}
