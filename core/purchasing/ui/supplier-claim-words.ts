import type { SupplierClaim } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import type { MessageKey, translate } from '@loomtiq/ui/shell';

type Translate = typeof translate;

/** A reason code with its words, as the host read them from the packs. */
export interface ClaimReason {
  code: string;
  label: string;
}

export const claimStatusTones = {
  open: 'warning',
  partly_settled: 'info',
  settled: 'success',
  withdrawn: 'neutral',
} as const satisfies Record<SupplierClaim['status'], string>;

export const claimStatusWords = {
  open: 'purchasing.claims.status.open',
  partly_settled: 'purchasing.claims.status.partly_settled',
  settled: 'purchasing.claims.status.settled',
  withdrawn: 'purchasing.claims.status.withdrawn',
} as const satisfies Record<SupplierClaim['status'], MessageKey>;

/** The order and its line, such as `PO-26-0042, line 2`. */
export function claimOrderLineText(claim: SupplierClaim, t: Translate): string {
  return t('purchasing.claims.orderLine', {
    order: textOrDash(claim.purchaseOrder.number),
    line: claim.purchaseOrderLineNumber,
  });
}

/** Where the claim was made: at a goods receipt, or when a rest was closed. */
export function claimSourceText({ goodsReceipt }: SupplierClaim, t: Translate): string {
  return goodsReceipt === null
    ? t('purchasing.claims.source.closedRest')
    : textOrDash(goodsReceipt.number);
}

/** The words of a reason, or its code when no pack in use has it any more. */
export function claimReasonText(code: string, reasons: readonly ClaimReason[]): string {
  return reasons.find((reason) => reason.code === code)?.label ?? code;
}
