import { releaseReservationsCommand } from '@loomtiq/inventory';
import { inventoryPorts, runInInventory } from './inventory-fixture';
import { branchOf } from './order-fixture';
import { home } from './recipe-fixture';

/** A promise and the function that keeps it. */
export function signal() {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
}

/** Long enough for a command that was just sent to come to the lock it has to wait for. */
export const reachTheLock = () => new Promise((resolve) => setTimeout(resolve, 200));

/** A store lets one hold go while `meanwhile` runs up to the lock it has to wait for. Gives what became of `meanwhile`. */
export async function releaseHoldDuring<Outcome>(
  reservationId: string,
  meanwhile: () => Promise<Outcome>,
): Promise<Outcome> {
  const released = signal();
  const mayCommit = signal();
  const release = releaseReservationsCommand({ branchId: branchOf(home()), ports: inventoryPorts });
  const slowRelease: typeof release = {
    ...release,
    handle: async (session) => {
      const written = await release.handle(session);
      released.give();
      await mayCommit.given;
      return written;
    },
  };
  const body = { reservationIds: [reservationId], reasonCode: 'not_needed' };
  const releasing = runInInventory(slowRelease, body);
  await released.given;
  const outcome = meanwhile();
  await reachTheLock();
  mayCommit.give();
  await releasing;
  return outcome;
}
