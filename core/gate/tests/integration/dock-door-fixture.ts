import type { AppDatabase } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { insertVisitDoor } from '../../infra/visit-door-repository';
import { home } from './gate-fixture';

/** Long enough for a second transaction to reach the lock the first one holds. */
export const TIME_TO_ASK_FOR_THE_LOCK_MS = 300;

/** Puts a vehicle on a door, the way the commands do once they hold the door's lock. */
export async function giveDoorIn(
  tx: AppDatabase,
  given: { gateVisitId: string; dockDoorId: string; branchId?: string; user?: SeededUser },
): Promise<void> {
  const { user = home().user, branchId = home().branch.id } = given;
  await insertVisitDoor(tx, {
    branchId,
    gateVisitId: given.gateVisitId,
    dockDoorId: given.dockDoorId,
    assignedBy: { id: user.id, name: user.email },
    stamp: { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 },
  });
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
