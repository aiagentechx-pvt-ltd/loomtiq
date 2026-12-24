import {
  packingListErrors,
  purchasingCommandErrors,
  type SaveExpectedReceiptInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  findExpectedReceiptReplaceTarget,
  findLiveReceiptBySupplierDocument,
} from '../infra/expected-receipt-repository';
import { refuseWith } from './errors';
import type { PurchasingCommandOptions } from './options';
import { supplierDocumentYearOf } from './supplier-document-year';

/**
 * `replaces` must name a voided receipt of the same branch, supplier and document number. The year
 * may differ, because a correction may move the date.
 */
async function assertReplacesVoidedReceipt(
  tx: AppDatabase,
  input: SaveExpectedReceiptInput,
  branchId: string,
): Promise<void> {
  if (input.replaces === null) return;
  const replaced = await findExpectedReceiptReplaceTarget(tx, input.replaces);
  if (
    replaced === null ||
    replaced.branchId !== branchId ||
    replaced.status !== 'voided' ||
    replaced.supplierId !== input.supplierId ||
    replaced.supplierDocumentRef !== input.supplierDocumentRef
  ) {
    refuseWith(packingListErrors.replacesInvalid, 'replaces');
  }
}

/**
 * Allows one live receipt (draft or submitted) per supplier document of a year, and returns the year
 * to store: null without a document. The partial unique index decides a race.
 */
export async function settleSupplierDocumentYear(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  input: SaveExpectedReceiptInput,
): Promise<string | null> {
  await assertReplacesVoidedReceipt(tx, input, options.branchId);
  if (input.supplierDocumentRef === null) return null;
  const { storedYear, matchingYears } = await supplierDocumentYearOf(
    tx,
    options.companyId,
    input.supplierDocumentDate ?? input.expectedArrivalDate,
  );
  const live = await findLiveReceiptBySupplierDocument(tx, {
    supplierId: input.supplierId,
    supplierDocumentRef: input.supplierDocumentRef,
    matchingYears,
  });
  if (live !== null) {
    refuseWith(purchasingCommandErrors.supplierDocumentInUse, 'supplierDocumentRef');
  }
  return storedYear;
}
