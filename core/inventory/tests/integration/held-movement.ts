import { uuidv7 } from '@loomtiq/db';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import { insertMovement } from '../../infra/ledger-repository';
import { branchId, clerk } from './inventory-fixtures';
import { writeStamp } from './stock-seed';

/** Ends the holding transaction without storing its movement. */
class ReleasedMovement extends Error {}

/**
 * Holds the command id of a movement that is never stored, until `release` runs. The posting with
 * that id changes its balances and then waits, so another command can meet it there. The hold rolls
 * back, unlike `holdUntilReleased`, so the waiting posting can then store its movement.
 */
export async function holdMovementOf(database: TestDatabase, commandId: string) {
  let letGo: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let markInserted: () => void = () => undefined;
  const inserted = new Promise<void>((resolve) => {
    markInserted = resolve;
  });
  const holding = asUser(database, clerk(), async (tx) => {
    await insertMovement(tx, writeStamp(clerk()), {
      id: uuidv7(),
      branchId: branchId(),
      movementType: 'transfer',
      commandId,
      businessDate: '2026-12-17',
      postedAt: new Date(),
      postedByName: 'Sample Clerk',
      sourceDocumentType: null,
      sourceDocumentId: null,
      sourceDocumentCode: null,
      reasonCode: null,
      note: null,
      dispositionId: null,
      reversalOf: null,
    });
    markInserted();
    await released;
    throw new ReleasedMovement();
  }).catch((error: unknown) => {
    if (!(error instanceof ReleasedMovement)) {
      throw error;
    }
  });
  await Promise.race([inserted, holding]);
  return {
    release: async () => {
      letGo();
      await holding;
    },
  };
}
