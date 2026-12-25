import type { BusinessToday } from '@loomtiq/access';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { InventoryPorts } from '@loomtiq/inventory';
import { branchTimeZone, businessToday, readBranch, readBranchTimeZones } from '@loomtiq/org';

/** The calendar date of an instant in a time zone, or in UTC when there is none. */
export function plainDateIn(timeZone: string | null, at: Date): string {
  if (!timeZone) {
    return at.toISOString().slice(0, 10);
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * The access module's business date (rule 4), from org's public reads. With an active branch it
 * is the date in that branch's time zone. Without one it is the earliest date across the time
 * zones of the tenant's active branches, so no branch sees a date it would call the future, the
 * same rule org uses for a unit that is not a branch. With no zone at all it falls back to UTC.
 */
export function orgBusinessToday(now: () => Date = () => new Date()): BusinessToday {
  return async (caller, activeBranchId) => {
    const at = now();
    if (activeBranchId) {
      return plainDateIn(branchTimeZone(await readBranch(caller, activeBranchId)), at);
    }
    const dates = (await readBranchTimeZones(caller)).map((zone) => plainDateIn(zone, at));
    return dates.length === 0
      ? plainDateIn(null, at)
      : dates.reduce((least, date) => (date < least ? date : least));
  };
}

/**
 * Today's date at one branch for a command that is already running: it reads the branch's time zone
 * in the command's own transaction, so it takes no second connection. `businessDateAtBranch` below
 * is for a caller that has not started one.
 */
export function branchTodayInTransaction(
  now: () => Date = () => new Date(),
): InventoryPorts['branchToday'] {
  return (tx, branchId) => businessToday(tx, branchId, now());
}

/**
 * Today's date at one branch, for the modules whose `businessDateOf` takes only a branch id
 * (inventory, purchasing, quality, shipping). The branch is read as the signed-in caller of the running
 * request, through org's public reads, so the caller's own scope applies. With no zone stored on
 * the branch the date is the UTC date, as `orgBusinessToday` gives. Outside a signed-in request
 * there is no caller to read as, and it refuses rather than guess a date. The read opens its own
 * transaction, so ask before a command starts: inside one it would hold a second connection, and
 * as many commands as the pool has connections would wait for each other.
 */
export function businessDateAtBranch(
  env: { db: AppDatabase; resolver: ScopeResolver },
  signedInAuth: () => VerifiedAuthContext | null,
  now: () => Date = () => new Date(),
): (branchId: string) => Promise<string> {
  return async (branchId) => {
    const auth = signedInAuth();
    if (!auth) {
      throw new Error(`No signed-in caller to read the time zone of branch ${branchId} as.`);
    }
    const branch = await readBranch({ db: env.db, auth, resolver: env.resolver }, branchId);
    return plainDateIn(branchTimeZone(branch), now());
  };
}
