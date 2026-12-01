import type { PurchasingPorts } from './ports';

/** What a command factory closes over: the request's branch and company, never body fields. */
export interface PurchasingCommandOptions {
  readonly branchId: string;
  /** For number allocation only. */
  readonly companyId: string;
  readonly ports: PurchasingPorts;
  readonly granted: ReadonlySet<string>;
}
