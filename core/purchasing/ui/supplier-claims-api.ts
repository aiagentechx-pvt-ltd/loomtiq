import type {
  SettleSupplierClaimInput,
  SupplierClaimDetail,
  SupplierClaimListQuery,
  SupplierClaimPage,
  SupplierClaimResult,
  WithdrawSupplierClaimInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type SupplierClaimWriteResult =
  { ok: true; result: SupplierClaimResult } | { ok: false; failure: WriteFailureBody };

/** The supplier claims page's reads and commands. */
export interface SupplierClaimsApi {
  claims(query: SupplierClaimListQuery): Promise<SupplierClaimPage>;
  claim(claimId: string): Promise<SupplierClaimDetail>;
  settleClaim(command: SettleSupplierClaimInput): Promise<SupplierClaimWriteResult>;
  withdrawClaim(command: WithdrawSupplierClaimInput): Promise<SupplierClaimWriteResult>;
}
