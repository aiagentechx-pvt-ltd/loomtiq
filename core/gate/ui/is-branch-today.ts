import { branchPlainDate } from '@loomtiq/ui/form';

/** Whether an instant falls on the branch's calendar day of `now`. */
export function isBranchToday(instant: string, now: Date, timeZone: string): boolean {
  return branchPlainDate(instant, timeZone) === branchPlainDate(now, timeZone);
}
