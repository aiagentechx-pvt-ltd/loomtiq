import {
  shelfLifeErrors,
  trackingErrors,
  type GoodsReceiptResult,
  type ReceiveResult,
} from '@loomtiq/contracts';
import { WriteError } from '@loomtiq/write';
import type { GoodsReceiptLineRecord } from '../infra/goods-receipt-repository';
import { PurchasingRefusal } from './errors';

type ShortLifeWarnings = GoodsReceiptResult['shortLifeWarnings'];

/** Where each receive line sent to inventory came from, at the position it was sent. */
interface SentLines {
  readonly origins: readonly {
    readonly line: { readonly line: Pick<GoodsReceiptLineRecord, 'lineNumber'> };
  }[];
}

/** Inventory's refusals of the lot a receipt line names. The confirm keeps their codes. */
const LOT_REFUSALS = [
  shelfLifeErrors.receiptLifeTooShort,
  trackingErrors.lotMismatch,
  trackingErrors.expiryRequired,
  trackingErrors.manufactureDateAfterToday,
  trackingErrors.attributeRequired,
] as const;

const RECEIVE_LINE_FIELD = /^lines\.(\d+)\./;

/** The number of the goods receipt line that the receive line at `index` came from. */
function receiptLineNumberOf(sent: SentLines, index: number): number {
  const origin = sent.origins[index];
  if (origin === undefined) {
    throw new Error(`Inventory answered for receive line ${index}, which was not sent.`);
  }
  return origin.line.line.lineNumber;
}

/**
 * A refusal of a lot, rethrown on the goods receipt line: inventory counts receive lines, and a line
 * with units sends several. The rest of the field stays: `shortLifeConfirmed` means that a person may
 * confirm the line, `lot.expiryDate` that the tenant refuses it (ADR-0038 D4). Every other error passes
 * unchanged, so `lines.<n>` in a refusal of a handling unit still counts receive lines.
 */
export function rethrowOnReceiptLine(error: unknown, sent: SentLines): never {
  if (!(error instanceof WriteError) || !('refusalCode' in error)) {
    throw error;
  }
  const refusal = LOT_REFUSALS.find(({ code }) => code === error.refusalCode);
  if (refusal === undefined) {
    throw error;
  }
  throw new PurchasingRefusal(
    refusal,
    (error.fields ?? []).map(({ field, message }) => ({
      field: field.replace(
        RECEIVE_LINE_FIELD,
        (_prefix, index: string) => `lines.${receiptLineNumberOf(sent, Number(index)) - 1}.`,
      ),
      message,
    })),
  );
}

/** Inventory's warnings by goods receipt line: units of one lot on a line give one warning. */
export function warningsByReceiptLine(received: ReceiveResult, sent: SentLines): ShortLifeWarnings {
  const warnings = new Map<string, ShortLifeWarnings[number]>();
  for (const warning of received.shortLifeWarnings) {
    const lineNumber = receiptLineNumberOf(sent, warning.lineNumber - 1);
    warnings.set(`${lineNumber}/${warning.lotCode}`, { ...warning, lineNumber });
  }
  return [...warnings.values()];
}
