import { and, desc, eq, inArray, sql, sum } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  deleteReplacements,
  insertReplacements,
  type NewClaimReplacement,
} from './claim-replacement-repository';
import {
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptDiscrepancyPhoto,
  goodsReceiptLine,
} from './schema';

export interface GoodsReceiptRecord {
  id: string;
  branchId: string;
  status: string;
  number: string | null;
  supplierId: string;
  expectedReceiptId: string | null;
  businessDate: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
  lastSavedBy: string;
  lastSavedByName: string;
}

export interface GoodsReceiptLineRecord {
  id: string;
  lineNumber: number;
  purchaseOrderLineId: string;
  expectedValue: string;
  openValue: string;
  countedValue: string;
  acceptedValue: string;
  unit: string;
  toLocationId: string;
  lotCode: string | null;
  lotManufactureDate: string | null;
  lotExpiryDate: string | null;
}

export interface DiscrepancyRecord {
  id: string;
  goodsReceiptLineId: string;
  kind: string;
  quantityValue: string;
  reasonCode: string;
  disposition: string;
  note: string | null;
}

export interface NewGoodsReceipt {
  id: string;
  branchId: string;
  supplierId: string;
  expectedReceiptId: string | null;
  businessDate: string;
  deliveryNoteRef: string | null;
  vehicleRef: string | null;
  /** Undefined when the save says nothing about the note: a stored one stays. */
  note: string | null | undefined;
  saverName: string;
  saverId: string;
}

interface NewDiscrepancy extends Omit<DiscrepancyRecord, 'goodsReceiptLineId' | 'id'> {
  photoFileIds: readonly string[];
}

export interface NewGoodsReceiptLine extends GoodsReceiptLineRecord {
  discrepancies: readonly NewDiscrepancy[];
  /** The claims these goods replace. */
  replacements?: readonly NewClaimReplacement[];
}

/** The primary key of a receipt line: a client may choose the id, so it can already be stored. */
export const GOODS_RECEIPT_LINE_PRIMARY_KEY = 'goods_receipt_line_pkey';

/** Writes lines, the claims they replace, their discrepancies and the discrepancies' photo links, four statements however many rows. */
async function insertLines(
  tx: AppDatabase,
  input: { receipt: { id: string; branchId: string }; lines: readonly NewGoodsReceiptLine[] },
  stamp: ReturnType<typeof stampInsert>,
): Promise<void> {
  const scope = { ...stamp, branchId: input.receipt.branchId };
  await tx.insert(goodsReceiptLine).values(
    input.lines.map(({ discrepancies: _discrepancies, replacements: _replacements, ...line }) => ({
      ...scope,
      ...line,
      goodsReceiptId: input.receipt.id,
    })),
  );
  await insertReplacements(tx, input.lines, scope);
  const discrepancyRows = input.lines.flatMap((line) =>
    line.discrepancies.map(({ photoFileIds, ...discrepancy }) => ({
      ...scope,
      ...discrepancy,
      id: uuidv7(),
      goodsReceiptLineId: line.id,
      photoFileIds,
    })),
  );
  if (discrepancyRows.length === 0) {
    return;
  }
  await tx
    .insert(goodsReceiptDiscrepancy)
    .values(discrepancyRows.map(({ photoFileIds: _photoFileIds, ...row }) => row));
  const photoRows = discrepancyRows.flatMap((row) =>
    row.photoFileIds.map((attachmentId) => ({
      ...scope,
      id: uuidv7(),
      goodsReceiptDiscrepancyId: row.id,
      attachmentId,
    })),
  );
  if (photoRows.length > 0) {
    await tx.insert(goodsReceiptDiscrepancyPhoto).values(photoRows);
  }
}

export async function insertGoodsReceipt(
  tx: AppDatabase,
  input: { receipt: NewGoodsReceipt; lines: readonly NewGoodsReceiptLine[]; stamp: WriteStamp },
): Promise<void> {
  const { receipt } = input;
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await tx.insert(goodsReceipt).values({
    ...stamp,
    id: receipt.id,
    branchId: receipt.branchId,
    status: 'draft',
    businessDate: receipt.businessDate,
    supplierId: receipt.supplierId,
    expectedReceiptId: receipt.expectedReceiptId,
    deliveryNoteRef: receipt.deliveryNoteRef,
    vehicleRef: receipt.vehicleRef,
    note: receipt.note,
    startedAt: input.stamp.at,
    createdByName: receipt.saverName,
    lastSavedByName: receipt.saverName,
    lastSavedBy: receipt.saverId,
  });
  await insertLines(tx, { receipt, lines: input.lines }, stamp);
}

/** Replaces a draft's header values and all its lines (children first), only if the version is current. */
export async function replaceGoodsReceiptDraft(
  tx: AppDatabase,
  input: {
    current: { id: string; branchId: string; version: number };
    header: Omit<NewGoodsReceipt, 'id' | 'branchId'>;
    lines: readonly NewGoodsReceiptLine[];
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const { current, header } = input;
  const updated = await tx
    .update(goodsReceipt)
    .set({
      supplierId: header.supplierId,
      expectedReceiptId: header.expectedReceiptId,
      businessDate: header.businessDate,
      deliveryNoteRef: header.deliveryNoteRef,
      vehicleRef: header.vehicleRef,
      note: header.note,
      lastSavedByName: header.saverName,
      lastSavedBy: header.saverId,
      ...stampUpdate({ ...input.stamp, version: current.version + 1 }),
    })
    .where(and(eq(goodsReceipt.id, current.id), eq(goodsReceipt.version, current.version)))
    .returning({ id: goodsReceipt.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const lineIds = tx
    .select({ id: goodsReceiptLine.id })
    .from(goodsReceiptLine)
    .where(eq(goodsReceiptLine.goodsReceiptId, current.id));
  const discrepancyIds = tx
    .select({ id: goodsReceiptDiscrepancy.id })
    .from(goodsReceiptDiscrepancy)
    .where(inArray(goodsReceiptDiscrepancy.goodsReceiptLineId, lineIds));
  await tx
    .delete(goodsReceiptDiscrepancyPhoto)
    .where(inArray(goodsReceiptDiscrepancyPhoto.goodsReceiptDiscrepancyId, discrepancyIds));
  await tx
    .delete(goodsReceiptDiscrepancy)
    .where(inArray(goodsReceiptDiscrepancy.goodsReceiptLineId, lineIds));
  await deleteReplacements(tx, current.id);
  await tx.delete(goodsReceiptLine).where(eq(goodsReceiptLine.goodsReceiptId, current.id));
  await insertLines(
    tx,
    { receipt: current, lines: input.lines },
    stampInsert({ ...input.stamp, version: 1 }),
  );
  return 'ok';
}

export async function findGoodsReceipt(
  tx: AppDatabase,
  id: string,
): Promise<GoodsReceiptRecord | null> {
  const rows = await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

/** The draft goods receipt of an expected receipt; the newest when older data holds several. */
export async function findOpenDraftId(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<string | null> {
  const rows = await tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(
      and(eq(goodsReceipt.expectedReceiptId, expectedReceiptId), eq(goodsReceipt.status, 'draft')),
    )
    .orderBy(desc(goodsReceipt.createdAt), desc(goodsReceipt.id))
    .limit(1);
  return rows[0]?.id ?? null;
}

export function findGoodsReceiptLines(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<GoodsReceiptLineRecord[]> {
  return tx
    .select({
      id: goodsReceiptLine.id,
      lineNumber: goodsReceiptLine.lineNumber,
      purchaseOrderLineId: goodsReceiptLine.purchaseOrderLineId,
      expectedValue: goodsReceiptLine.expectedValue,
      openValue: goodsReceiptLine.openValue,
      countedValue: goodsReceiptLine.countedValue,
      acceptedValue: goodsReceiptLine.acceptedValue,
      unit: goodsReceiptLine.unit,
      toLocationId: goodsReceiptLine.toLocationId,
      lotCode: goodsReceiptLine.lotCode,
      lotManufactureDate: goodsReceiptLine.lotManufactureDate,
      lotExpiryDate: goodsReceiptLine.lotExpiryDate,
    })
    .from(goodsReceiptLine)
    .where(eq(goodsReceiptLine.goodsReceiptId, goodsReceiptId))
    .orderBy(goodsReceiptLine.lineNumber);
}

/** The discrepancies in the order the clerk entered them: a save writes them in that order with time-ordered ids. */
export function findDiscrepancies(
  tx: AppDatabase,
  lineIds: readonly string[],
): Promise<DiscrepancyRecord[]> {
  return tx
    .select()
    .from(goodsReceiptDiscrepancy)
    .where(inArray(goodsReceiptDiscrepancy.goodsReceiptLineId, [...lineIds]))
    .orderBy(goodsReceiptDiscrepancy.id);
}

/** The photo file ids of each discrepancy, in the order they were saved. */
export async function findDiscrepancyPhotos(
  tx: AppDatabase,
  discrepancyIds: readonly string[],
): Promise<Map<string, string[]>> {
  const rows = await tx
    .select({
      discrepancyId: goodsReceiptDiscrepancyPhoto.goodsReceiptDiscrepancyId,
      attachmentId: goodsReceiptDiscrepancyPhoto.attachmentId,
    })
    .from(goodsReceiptDiscrepancyPhoto)
    .where(inArray(goodsReceiptDiscrepancyPhoto.goodsReceiptDiscrepancyId, [...discrepancyIds]))
    .orderBy(goodsReceiptDiscrepancyPhoto.createdAt, goodsReceiptDiscrepancyPhoto.id);
  const byDiscrepancy = new Map<string, string[]>();
  for (const row of rows) {
    byDiscrepancy.set(row.discrepancyId, [
      ...(byDiscrepancy.get(row.discrepancyId) ?? []),
      row.attachmentId,
    ]);
  }
  return byDiscrepancy;
}

/**
 * Replaces the open and the expected quantity of these lines. They are always stored already, so
 * the insert never adds one: it is how one statement gives each line its own value.
 */
export async function storeJudgedQuantities(
  tx: AppDatabase,
  input: {
    receipt: { id: string; branchId: string };
    lines: readonly GoodsReceiptLineRecord[];
    stamp: WriteStamp;
  },
): Promise<void> {
  const { receipt, lines } = input;
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await tx
    .insert(goodsReceiptLine)
    .values(
      lines.map((line) => ({
        ...line,
        ...stamp,
        branchId: receipt.branchId,
        goodsReceiptId: receipt.id,
      })),
    )
    .onConflictDoUpdate({
      target: goodsReceiptLine.id,
      set: {
        openValue: sql`excluded.open_value`,
        expectedValue: sql`excluded.expected_value`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
        version: sql`${goodsReceiptLine.version} + 1`,
      },
    });
}

/** Accepted quantity already received on each order line, from confirmed receipts only. */
export async function sumReceivedByOrderLine(
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      orderLineId: goodsReceiptLine.purchaseOrderLineId,
      received: sum(goodsReceiptLine.acceptedValue),
    })
    .from(goodsReceiptLine)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptLine.goodsReceiptId))
    .where(
      and(
        inArray(goodsReceiptLine.purchaseOrderLineId, [...orderLineIds]),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    )
    .groupBy(goodsReceiptLine.purchaseOrderLineId);
  return new Map(rows.map((row) => [row.orderLineId, row.received ?? '0']));
}

export const GOODS_RECEIPT_NUMBER_INDEX = 'goods_receipt_tenant_number_uidx';

/** What a draft becomes. Only a confirm carries a number, a posting and its own business date. */
type GoodsReceiptChange =
  | { status: 'confirmed'; number: string; movementId: string | null; confirmedOn: string }
  | { status: 'discarded' };

/** Moves a draft to its next status, only if the stored version is still the one read. */
export async function moveGoodsReceipt(
  tx: AppDatabase,
  input: {
    current: { id: string; version: number };
    change: GoodsReceiptChange;
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const { change } = input;
  const updated = await tx
    .update(goodsReceipt)
    .set({
      ...change,
      ...(change.status === 'confirmed' ? { confirmedAt: input.stamp.at } : {}),
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(eq(goodsReceipt.id, input.current.id), eq(goodsReceipt.version, input.current.version)),
    )
    .returning({ id: goodsReceipt.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}
