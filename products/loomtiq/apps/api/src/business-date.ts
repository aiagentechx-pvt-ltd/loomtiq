import type { BusinessToday } from '@loomtiq/access';
import { branchTimeZone, readBranch, readBranchTimeZones } from '@loomtiq/org';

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
