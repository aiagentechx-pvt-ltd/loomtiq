import type { PackingListPreview } from '@loomtiq/contracts';
import type { MappedRow } from '@loomtiq/migration';
import { deriveCommandId } from '@loomtiq/write';
import {
  findLiveReceiptBySupplierDocument,
  findNewestVoidedReceiptId,
} from '../infra/expected-receipt-repository';
import { readInScope, type PurchasingReadCaller } from './read-support';
import { supplierDocumentYearOf } from './supplier-document-year';

/** What the stored receipts say about the supplier document of an uploaded packing list. */
export interface PackingListDocument {
  /** Null when the rows name none, or more than one. */
  readonly number: string | null;
  readonly liveReceipt: PackingListPreview['liveReceipt'];
  /** The voided receipt this import replaces. */
  readonly replaces: string | null;
  readonly commandId: string | null;
}

/** The document number of a row: its own cell, or else the file's header block. */
export function documentNumberOfRow(row: MappedRow, headerDocument: string | null): string | null {
  return row.values['supplierDocumentNumber']?.trim() || headerDocument;
}

/** The distinct document numbers the rows name. */
export function documentNumbersOf(
  rows: readonly MappedRow[],
  headerDocument: string | null,
): string[] {
  const named = rows.map((row) => documentNumberOfRow(row, headerDocument));
  return [...new Set(named.filter((documentNumber): documentNumber is string => !!documentNumber))];
}

/**
 * One id per branch, document number and year: the same file is a repeat only at its own branch, and
 * a number that starts again next year is a new import.
 */
function commandIdOf(source: {
  branchId: string;
  supplierId: string;
  documentNumber: string;
  documentYear: string;
  replaces: string | null;
}): string {
  const importKey = `branch:${source.branchId}:year:${source.documentYear}:supplier_document:${source.documentNumber}`;
  return deriveCommandId(
    source.supplierId,
    source.replaces === null ? importKey : `${importKey}:replaces:${source.replaces}`,
  );
}

function liveReceiptOf(
  live: Awaited<ReturnType<typeof findLiveReceiptBySupplierDocument>>,
): PackingListPreview['liveReceipt'] {
  if (live === null) return null;
  return {
    id: live.id,
    number: live.number,
    status: live.status as 'draft' | 'submitted' | 'voided',
  };
}

/**
 * Reads the document's live receipt and settles what the import replaces. Without a `replaces` from
 * the caller it is the newest voided receipt of the document: the command id must change after a
 * void, or the voided receipt's stored result would come back as a success.
 */
export async function readPackingListDocument(
  caller: PurchasingReadCaller,
  request: {
    readonly supplierId: string;
    readonly branchId: string;
    readonly replaces: string | null;
    readonly documentNumbers: readonly string[];
    /** The document's own date, or the arrival date when it has none. It decides the year. */
    readonly documentDate: string;
  },
): Promise<PackingListDocument> {
  const [documentNumber] = request.documentNumbers;
  if (documentNumber === undefined || request.documentNumbers.length > 1) {
    return { number: null, liveReceipt: null, replaces: request.replaces, commandId: null };
  }
  const { supplierId, branchId } = request;
  const companyId = await caller.ports.companyOfBranch(caller.auth, branchId);
  return readInScope(caller, async (tx) => {
    const year = await supplierDocumentYearOf(tx, companyId, request.documentDate);
    const document = {
      supplierId,
      supplierDocumentRef: documentNumber,
      matchingYears: year.matchingYears,
    };
    const live = await findLiveReceiptBySupplierDocument(tx, document);
    const replaces = request.replaces ?? (await findNewestVoidedReceiptId(tx, branchId, document));
    return {
      number: documentNumber,
      liveReceipt: liveReceiptOf(live),
      replaces,
      commandId: commandIdOf({
        branchId,
        supplierId,
        documentNumber,
        documentYear: year.storedYear,
        replaces,
      }),
    };
  });
}
