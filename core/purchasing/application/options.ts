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
  /** The host's business date of a branch; the draft, confirm and discard commands stamp it, never the body. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
}
