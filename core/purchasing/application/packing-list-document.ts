import type { PackingListPreview } from '@loomtiq/contracts';
import type { MappedRow } from '@loomtiq/migration';
import { deriveCommandId } from '@loomtiq/write';
import {
  findLiveReceiptBySupplierDocument,
  findNewestVoidedReceiptId,
} from '../infra/expected-receipt-repository';
import { readInScope, type PurchasingReadCaller } from './read-support';

/** What the stored receipts say about the supplier document of an uploaded packing list. */
export interface PackingListDocument {
  /** Null when the rows name none, or more than one. */
  readonly number: string | null;
  readonly liveReceipt: PackingListPreview['liveReceipt'];
  /** The voided receipt this import replaces. */
  readonly replaces: string | null;
  readonly commandId: string | null;
}

/** The document a row belongs to: its own cell, or else the file's header block. */
export function documentOfRow(row: MappedRow, headerDocument: string | null): string | null {
  return row.values['supplierDocumentNumber']?.trim() || headerDocument;
}

/** The distinct documents the rows name. */
export function documentsOf(rows: readonly MappedRow[], headerDocument: string | null): string[] {
  const named = rows.map((row) => documentOfRow(row, headerDocument));
  return [...new Set(named.filter((document): document is string => !!document))];
}

function commandIdOf(supplierId: string, document: string, replaces: string | null): string {
  return deriveCommandId(
    supplierId,
    replaces === null
      ? `supplier_document:${document}`
      : `supplier_document:${document}:replaces:${replaces}`,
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
    readonly documents: readonly string[];
  },
): Promise<PackingListDocument> {
  const [document] = request.documents;
  if (document === undefined || request.documents.length > 1) {
    return { number: null, liveReceipt: null, replaces: request.replaces, commandId: null };
  }
  return readInScope(caller, async (tx) => {
    const { supplierId, branchId } = request;
    const live = await findLiveReceiptBySupplierDocument(tx, supplierId, document);
    const replaces =
      request.replaces ??
      (await findNewestVoidedReceiptId(tx, {
        supplierId,
        branchId,
        supplierDocumentRef: document,
      }));
    return {
      number: document,
      liveReceipt: liveReceiptOf(live),
      replaces,
      commandId: commandIdOf(supplierId, document, replaces),
    };
  });
}
