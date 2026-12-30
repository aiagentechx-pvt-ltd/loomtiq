import { goodsReceiptDetailSchema, type GoodsReceiptDetail } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { receiptTolerance, type ToleranceCheck } from '../domain/receipt-tolerance';
import { deriveUnloading } from '../domain/unloading-state';
import {
  findDiscrepancies,
  findDiscrepancyPhotos,
  findGoodsReceiptLines,
  type GoodsReceiptLineRecord,
} from '../infra/goods-receipt-repository';
import {
  findReplacements,
  type ClaimReplacementRecord,
} from '../infra/claim-replacement-repository';
import { findPackageIssues } from '../infra/package-issue-repository';
import { findUnloadingEvents, type UnloadingEventRecord } from '../infra/unloading-repository';
import { findOrderLineHeads, findReceiptHeader } from '../infra/read-queries';
import { findWaitingChargeOf, type RecordedWaitingCharge } from '../infra/read-waiting-queries';
import { acceptedLines, type AcceptedLine, withQuantitiesOfNow } from './accepted-lines';
import type { NamedRecord, PurchasingPorts } from './ports';
import { notFound } from './errors';
import { heldPhotoIds } from './goods-receipt-photos';
import { findClosedShortages } from './closed-shortages';
import { checkLineTolerance } from './line-tolerance';
import { packageIssueView } from './package-issue-view';
import { reasonLabelsOf } from './package-weighing-view';
import { receivedUnitsOfLines } from './read-received-units';
import { readStillExpectedByOrderLine } from './still-expected';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

function toleranceView(entry: AcceptedLine, check: ToleranceCheck) {
  const { line } = entry;
  return {
    openQuantity: quantityOf(line.openValue, line.unit),
    overPercent: check.overPercent,
    underPercent: check.underPercent,
    approvalBeyond: receiptTolerance.approvalBeyond,
    result: check.result,
  };
}

function discrepancyViews(entry: AcceptedLine, photos: ReadonlyMap<string, readonly string[]>) {
  return entry.discrepancies.map((discrepancy) => ({
    discrepancyId: discrepancy.id,
    kind: discrepancy.kind,
    quantity: quantityOf(discrepancy.quantityValue, entry.line.unit),
    reasonCode: discrepancy.reasonCode,
    disposition: discrepancy.disposition,
    note: discrepancy.note,
    photoFileIds: photos.get(discrepancy.id) ?? [],
  }));
}

function unloadingView(events: readonly UnloadingEventRecord[]) {
  const { state, workedSeconds, runningSince } = deriveUnloading(events);
  return {
    state,
    workedSeconds,
    runningSince: runningSince?.toISOString() ?? null,
    events: events.map((event) => ({
      action: event.action,
      at: event.at.toISOString(),
      reason: event.reason,
      by: { id: event.byId, name: event.byName },
    })),
  };
}

function waitingChargeView(charge: RecordedWaitingCharge | null) {
  if (!charge) {
    return null;
  }
  return {
    id: charge.id,
    gateVisitId: charge.gateVisitId,
    gateInAt: charge.gateInAt.toISOString(),
    unloadingStartedAt: charge.unloadingStartedAt.toISOString(),
    waitingSeconds: charge.waitingSeconds,
    freeMinutes: charge.freeMinutes,
    chargeableMinutes: charge.chargeableMinutes,
    ratePerHour: charge.rate,
    amount: charge.amount,
  };
}

interface Lookups {
  readonly heads: Awaited<ReturnType<typeof findOrderLineHeads>>;
  readonly items: ReadonlyMap<string, NamedRecord>;
  readonly locations: ReadonlyMap<string, { readonly id: string; readonly code: string }>;
  readonly discrepancyPhotos: ReadonlyMap<string, readonly string[]>;
  readonly replacements: readonly ClaimReplacementRecord[];
  readonly unitsOfLine: Awaited<ReturnType<typeof receivedUnitsOfLines>>;
}

function lotView(line: GoodsReceiptLineRecord) {
  if (!line.lotCode) {
    return null;
  }
  return {
    code: line.lotCode,
    attributes: [],
    manufactureDate: line.lotManufactureDate,
    expiryDate: line.lotExpiryDate,
  };
}

function lineView(entry: AcceptedLine, check: ToleranceCheck | undefined, lookups: Lookups) {
  const { line } = entry;
  const head = lookups.heads.find((candidate) => candidate.id === line.purchaseOrderLineId);
  const location = lookups.locations.get(line.toLocationId);
  if (!head || !location || !check) {
    throw new Error(`Line ${line.id} refers to a record that is not visible.`);
  }
  return {
    lineId: line.id,
    lineNumber: line.lineNumber,
    purchaseOrder: { id: head.orderId, number: head.orderNumber },
    purchaseOrderLineId: line.purchaseOrderLineId,
    item: named(lookups.items, head.itemId),
    variant: null,
    expectedQuantity: quantityOf(line.expectedValue, line.unit),
    countedQuantity: quantityOf(line.countedValue, line.unit),
    acceptedQuantity: quantityOf(entry.accepted, line.unit),
    toLocation: { id: location.id, code: location.code },
    lot: lotView(line),
    units: lookups.unitsOfLine.get(line.id) ?? [],
    discrepancies: discrepancyViews(entry, lookups.discrepancyPhotos),
    replacesClaims: lookups.replacements
      .filter(({ goodsReceiptLineId }) => goodsReceiptLineId === line.id)
      .map(({ supplierClaimId, quantityValue }) => ({
        claimId: supplierClaimId,
        quantity: quantityOf(quantityValue, line.unit),
      })),
    toleranceCheck: toleranceView(entry, check),
    needsApproval: check.needsApproval,
  };
}

/** The flagged packages, and the photos that belong to the receipt itself and not to a flag or a discrepancy. */
async function issuesAndPhotosView(
  tx: AppDatabase,
  receipt: {
    goodsReceiptId: string;
    discrepancyPhotos: Lookups['discrepancyPhotos'];
    ports: PurchasingPorts;
  },
) {
  const { goodsReceiptId, discrepancyPhotos, ports } = receipt;
  // Read before the issues: a package flagged in between must not leave its photo among the receipt's
  // own, because the page would then name it in every save and be refused.
  const held = await heldPhotoIds(tx, goodsReceiptId);
  const issues = await findPackageIssues(tx, goodsReceiptId);
  const listedElsewhere = new Set([
    ...[...discrepancyPhotos.values()].flat(),
    ...issues.flatMap((issue) => issue.photoAttachmentIds),
  ]);
  const reasonLabels = reasonLabelsOf(ports.packageIssueReasons?.() ?? []);
  return {
    photoFileIds: held.filter((photoId) => !listedElsewhere.has(photoId)),
    packageIssues: issues.map((issue) => packageIssueView(issue, reasonLabels)),
  };
}

/**
 * A draft is judged against what is open and expected now, as its confirm will. Any other receipt is
 * judged as it was stored.
 */
async function judgedLines(
  tx: AppDatabase,
  receipt: { status: string; expectedReceiptId: string | null },
  lines: { stored: readonly GoodsReceiptLineRecord[]; heads: Lookups['heads'] },
): Promise<readonly GoodsReceiptLineRecord[]> {
  const { stored, heads } = lines;
  if (receipt.status !== 'draft') {
    return stored;
  }
  const stillExpected = await readStillExpectedByOrderLine(tx, receipt.expectedReceiptId);
  return withQuantitiesOfNow(tx, stored, { orderLines: heads, stillExpected });
}

/** The units received on the lines, and the claims their goods replace. */
async function unitsAndReplacements(
  tx: AppDatabase,
  goodsReceiptId: string,
  lines: readonly GoodsReceiptLineRecord[],
): Promise<Pick<Lookups, 'unitsOfLine' | 'replacements'>> {
  return {
    unitsOfLine: await receivedUnitsOfLines(tx, goodsReceiptId, lines),
    replacements: await findReplacements(tx, goodsReceiptId),
  };
}

/** The tolerance check of each line, in line order. */
async function toleranceChecksOf(
  tx: AppDatabase,
  receipt: Parameters<typeof findClosedShortages>[1],
  entries: readonly AcceptedLine[],
): Promise<ToleranceCheck[]> {
  const closedShortages = await findClosedShortages(tx, receipt, entries);
  return entries.map(({ line }) => checkLineTolerance(line, { entries, closedShortages }));
}

/**
 * One goods receipt with its lines, in the caller's scope. It opens its own transaction, and throws
 * not found for an id the caller cannot see.
 */
export async function readGoodsReceipt(
  caller: PurchasingReadCaller,
  id: string,
): Promise<GoodsReceiptDetail> {
  return readInScope(caller, async (tx) => {
    const receipt = await findReceiptHeader(tx, id);
    if (!receipt) {
      throw notFound('Goods receipt', id);
    }
    const stored = await findGoodsReceiptLines(tx, id);
    const heads = await findOrderLineHeads(
      tx,
      stored.map((line) => line.purchaseOrderLineId),
    );
    const discrepancies = await findDiscrepancies(
      tx,
      stored.map((line) => line.id),
    );
    const entries = acceptedLines(await judgedLines(tx, receipt, { stored, heads }), discrepancies);
    const discrepancyPhotos = await findDiscrepancyPhotos(
      tx,
      discrepancies.map((discrepancy) => discrepancy.id),
    );
    const { ports } = caller;
    const items = await ports.lookupItems(
      tx,
      heads.map((head) => head.itemId),
    );
    const locations = await ports.lookupLocations(
      tx,
      stored.map((line) => line.toLocationId),
    );
    const suppliers = await ports.lookupSuppliers(tx, [receipt.supplierId]);
    const ofLines = await unitsAndReplacements(tx, id, stored);
    const lookups = { heads, items, locations, discrepancyPhotos, ...ofLines };
    const checks = await toleranceChecksOf(tx, receipt, entries);
    return goodsReceiptDetailSchema.parse({
      id: receipt.id,
      number: receipt.number,
      version: receipt.version,
      status: receipt.status,
      businessDate: receipt.businessDate,
      supplier: named(suppliers, receipt.supplierId),
      expectedReceiptId: receipt.expectedReceiptId,
      deliveryNoteRef: receipt.deliveryNoteRef,
      vehicleRef: receipt.vehicleRef,
      note: receipt.note,
      startedAt: receipt.startedAt.toISOString(),
      confirmedAt: receipt.confirmedAt?.toISOString() ?? null,
      createdBy: { id: receipt.createdBy, name: receipt.createdByName },
      lastSavedBy: { id: receipt.lastSavedBy, name: receipt.lastSavedByName },
      needsApproval: checks.some((check) => check.needsApproval),
      movementId: receipt.movementId,
      unloading: unloadingView(await findUnloadingEvents(tx, id)),
      waitingCharge: waitingChargeView(await findWaitingChargeOf(tx, id)),
      ...(await issuesAndPhotosView(tx, { goodsReceiptId: id, discrepancyPhotos, ports })),
      lines: entries.map((entry, index) => lineView(entry, checks[index], lookups)),
    });
  });
}
