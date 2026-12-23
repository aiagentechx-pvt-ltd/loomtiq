import type { WorkingContext } from '@loomtiq/contracts';
import type { BusinessDateCaller } from './business-date';

/**
 * What the host reads for the branch: names from org, the branch's business date and its time zone.
 */
export type BranchContext = Pick<
  WorkingContext,
  'company' | 'division' | 'branch' | 'businessDate' | 'timeZone'
>;

/**
 * Reads the organisation names, the business date and the time zone for the branch the request works in.
 * The caller carries the request's own scope. Access does not import org: the api host
 * builds this port, like `BusinessToday`.
 */
export type BranchContextReader = (
  caller: BusinessDateCaller,
  branchId: string,
) => Promise<BranchContext>;

/** A branch's code and name, read for the signed-in caller. */
export type BranchName = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  /** The visible division above the branch today, or null when there is none. */
  division: { id: string; name: string } | null;
};

/**
 * Reads one branch's code and name with the caller's scope (the caller's assignment must reach
 * the branch). The api host builds it from org, like `BranchContextReader`.
 */
export type BranchNameReader = (
  caller: BusinessDateCaller,
  branchId: string,
) => Promise<BranchName>;

/**
 * Reads the code and name of several branches with the caller's scope in one call (the caller's
 * assignment must reach every id). It answers each id once; access refuses an answer that omits one.
 */
export type BranchNameListReader = (
  caller: BusinessDateCaller,
  branchIds: readonly string[],
) => Promise<readonly BranchName[]>;

/** Used when the host gives no reader: no names are known, so the home page shows none. */
export const emptyBranchContext: BranchContext = {
  company: null,
  division: null,
  branch: null,
  businessDate: null,
  timeZone: null,
};
