import { and, desc, eq, inArray, notExists, type SQL } from 'drizzle-orm';
import type { expectedReceiptStatuses, submitterKinds } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { liveReceiptStatuses } from './check-sql';
import { confirmedReceiptsOf } from './open-line-queries';
import { expectedReceipt, expectedReceiptLine } from './schema';

export type ExpectedReceiptStatus = (typeof expectedReceiptStatuses)[number];

/** Partial unique index: one live receipt per tenant, supplier, supplier document and its year. */
export const EXPECTED_RECEIPT_LIVE_SUPPLIER_DOCUMENT_INDEX =
  'expected_receipt_live_supplier_document_uidx';

export interface ExpectedReceiptRecord {
  id: string;
  branchId: string;
  supplierId: string;
  status: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

/** Branch, status and document fields needed to decide whether `replaces` names a valid voided receipt. */
export interface ExpectedReceiptReplaceTarget {
  id: string;
  branchId: string;
  status: string;
  supplierId: string;
  supplierDocumentRef: string | null;
}

export interface ExpectedReceiptSummary {
  id: string;
  /** Null while the receipt is a draft. */
  number: string | null;
  supplierId: string;
  status: string;
  branchId: string;
}

export interface NewExpectedReceipt {
  id: string;
  branchId: string;
  supplierId: string;
  expectedArrivalDate: string;
  supplierDocumentRef: string | null;
  supplierDocumentYear: string | null;
  vehicleRef: string | null;
  replaces: string | null;
}

export interface NewExpectedReceiptLine {
  id: string;
  purchaseOrderLineId: string;
  quantityValue: string;
  quantityUnit: string;
  supplierLotCode: string | null;
}

export async function insertExpectedReceipt(
  tx: AppDatabase,
  input: {
    receipt: NewExpectedReceipt;
    lines: readonly NewExpectedReceiptLine[];
    submittedBy: (typeof submitterKinds)[number];
    stamp: WriteStamp;
  },
): Promise<void> {
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await tx.insert(expectedReceipt).values({
    ...stamp,
    ...input.receipt,
    status: 'draft',
    submittedBy: input.submittedBy,
  });
  await tx.insert(expectedReceiptLine).values(
    input.lines.map((line) => ({
      ...stamp,
      ...line,
      branchId: input.receipt.branchId,
      expectedReceiptId: input.receipt.id,
    })),
  );
}

export async function findExpectedReceipt(
  tx: AppDatabase,
  id: string,
): Promise<ExpectedReceiptRecord | null> {
  const rows = await tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Reads the receipt and holds its row until the transaction ends, so a void and a goods receipt draft cannot overlap. */
export async function findExpectedReceiptForUpdate(
  tx: AppDatabase,
  id: string,
): Promise<ExpectedReceiptRecord | null> {
  const rows = await tx
    .select()
    .from(expectedReceipt)
    .where(eq(expectedReceipt.id, id))
    .limit(1)
    .for('update');
  return rows[0] ?? null;
}

/** Moves the receipt to a status, only if the stored version is still the one read. */
export async function changeExpectedReceiptRow(
  tx: AppDatabase,
  input: {
    current: { id: string; version: number };
    change: { status: ExpectedReceiptStatus; number?: string };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(expectedReceipt)
    .set({
      ...input.change,
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(
        eq(expectedReceipt.id, input.current.id),
        eq(expectedReceipt.version, input.current.version),
      ),
    )
    .returning({ id: expectedReceipt.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Sets the number and submits the receipt, only if the stored version is still the one read. */
export function submitExpectedReceiptRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; number: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const { number, ...rest } = input;
  return changeExpectedReceiptRow(tx, { ...rest, change: { status: 'submitted', number } });
}

/** Sets the status to voided, only if the stored version is still the one read. */
export function voidExpectedReceiptRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  return changeExpectedReceiptRow(tx, { ...input, change: { status: 'voided' } });
}

/** What a submitted expected receipt declared, by purchase order line. */
export async function findExpectedQuantities(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      purchaseOrderLineId: expectedReceiptLine.purchaseOrderLineId,
      quantityValue: expectedReceiptLine.quantityValue,
    })
    .from(expectedReceiptLine)
    .where(eq(expectedReceiptLine.expectedReceiptId, expectedReceiptId));
  return new Map(rows.map((row) => [row.purchaseOrderLineId, row.quantityValue]));
}

/** The expected receipts with these ids that the caller's scope shows, in one query. */
export function findExpectedReceiptsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ExpectedReceiptSummary[]> {
  return tx
    .select({
      id: expectedReceipt.id,
      number: expectedReceipt.number,
      supplierId: expectedReceipt.supplierId,
      status: expectedReceipt.status,
      branchId: expectedReceipt.branchId,
    })
    .from(expectedReceipt)
    .where(inArray(expectedReceipt.id, [...ids]));
}

/** A supplier's document: its number means one document only within a year. */
export interface SupplierDocumentKey {
  readonly supplierId: string;
  readonly supplierDocumentRef: string;
  /** Every year label a stored receipt of this document may carry. */
  readonly matchingYears: readonly string[];
}

function isSupplierDocument(document: SupplierDocumentKey) {
  return and(
    eq(expectedReceipt.supplierId, document.supplierId),
    eq(expectedReceipt.supplierDocumentRef, document.supplierDocumentRef),
    inArray(expectedReceipt.supplierDocumentYear, [...document.matchingYears]),
  );
}

/** A live (not voided) expected receipt of this supplier that already carries this document. */
export function findLiveReceiptBySupplierDocument(
  tx: AppDatabase,
  document: SupplierDocumentKey,
): Promise<ExpectedReceiptSummary | null> {
  return findNewestLiveReceipt(tx, isSupplierDocument(document));
}

/**
 * A live expected receipt with this document number of any year whose goods have not come yet.
 * Without the last condition the number of a delivery that came could never be used again.
 */
export function findAwaitedReceiptOfAnyYear(
  tx: AppDatabase,
  document: Omit<SupplierDocumentKey, 'matchingYears'>,
): Promise<ExpectedReceiptSummary | null> {
  return findNewestLiveReceipt(
    tx,
    and(
      eq(expectedReceipt.supplierId, document.supplierId),
      eq(expectedReceipt.supplierDocumentRef, document.supplierDocumentRef),
      notExists(confirmedReceiptsOf(tx)),
    ),
  );
}

async function findNewestLiveReceipt(
  tx: AppDatabase,
  condition: SQL | undefined,
): Promise<ExpectedReceiptSummary | null> {
  const rows = await tx
    .select({
      id: expectedReceipt.id,
      number: expectedReceipt.number,
      supplierId: expectedReceipt.supplierId,
      status: expectedReceipt.status,
      branchId: expectedReceipt.branchId,
    })
    .from(expectedReceipt)
    .where(and(condition, inArray(expectedReceipt.status, liveReceiptStatuses)))
    .orderBy(desc(expectedReceipt.id))
    .limit(1);
  return rows[0] ?? null;
}

/** The newest voided receipt of the branch that carries this document. Ids are time-ordered. */
export async function findNewestVoidedReceiptId(
  tx: AppDatabase,
  branchId: string,
  document: SupplierDocumentKey,
): Promise<string | null> {
  const rows = await tx
    .select({ id: expectedReceipt.id })
    .from(expectedReceipt)
    .where(
      and(
        eq(expectedReceipt.branchId, branchId),
        isSupplierDocument(document),
        eq(expectedReceipt.status, 'voided'),
      ),
    )
    .orderBy(desc(expectedReceipt.id))
    .limit(1);
  return rows[0]?.id ?? null;
}

/** The receipt a new one may name in `replaces`, or null when the id is unknown. */
export async function findExpectedReceiptReplaceTarget(
  tx: AppDatabase,
  id: string,
): Promise<ExpectedReceiptReplaceTarget | null> {
  const rows = await tx
    .select({
      id: expectedReceipt.id,
      branchId: expectedReceipt.branchId,
      status: expectedReceipt.status,
      supplierId: expectedReceipt.supplierId,
      supplierDocumentRef: expectedReceipt.supplierDocumentRef,
    })
    .from(expectedReceipt)
    .where(eq(expectedReceipt.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/** Number and status of a stored expected receipt after submit. */
export async function findExpectedReceiptOutcome(
  tx: AppDatabase,
  id: string,
): Promise<{ number: string | null; status: string } | null> {
  const rows = await tx
    .select({ number: expectedReceipt.number, status: expectedReceipt.status })
    .from(expectedReceipt)
    .where(eq(expectedReceipt.id, id))
    .limit(1);
  return rows[0] ?? null;
}
