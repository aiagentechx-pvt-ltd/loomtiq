import type { PurchasingPorts } from './ports';

/** What a command factory closes over: the request's branch and company, never body fields. */
export interface PurchasingCommandOptions {
  readonly branchId: string;
  /** For number allocation only. */
  readonly companyId: string;
  readonly ports: PurchasingPorts;
  readonly granted: ReadonlySet<string>;
  /** The supplier the signed-in user acts for; absent or null for our staff. */
  readonly partyId?: string | null;
}

/**
 * For the draft, confirm and discard commands, which stamp the business date of their branch. The
 * host gives it, never the body. It is read before the command starts, because the host reads it
 * over a database connection of its own.
 */
export interface DatedCommandOptions extends PurchasingCommandOptions {
  readonly businessDate: string;
}
