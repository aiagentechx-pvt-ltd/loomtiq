import { inboundStages, type InboundBoardRow, type PurchaseOrderRow } from '@loomtiq/contracts';

/** 75 rows give 56 open (Active) rows so the Active tab needs Load more. */
const SAMPLE_ROW_COUNT = 75;

const idKind = { expectedReceipt: 1, goodsReceipt: 2, supplier: 3 } as const;

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

/**
 * Fixed business date for the sample store. At this date the sample has rows expected
 * today (for example ER-0008), overdue expected rows, and unloading rows.
 */
export const purchasingSampleBusinessDate = '2026-12-09';

const MILLISECONDS_PER_DAY = 86_400_000;

const dayBeforeSampleBusinessDate = new Date(
  Date.parse(purchasingSampleBusinessDate) - MILLISECONDS_PER_DAY,
)
  .toISOString()
  .slice(0, 10);

const packageTypeKeys = ['unit_a', 'unit_b'] as const;

const suppliers = [
  { code: 'SUP-001', name: 'First Supplier' },
  { code: 'SUP-002', name: 'Second Supplier' },
  { code: 'SUP-003', name: 'Third Supplier' },
] as const;

function numberText(prefix: string, index: number): string {
  return `${prefix}-${String(index).padStart(4, '0')}`;
}

function packageCountsOf(index: number): InboundBoardRow['packageCounts'] {
  if (index % 3 === 0) {
    return [];
  }
  if (index % 3 === 1) {
    return [{ typeKey: 'unit_a', count: 2 + (index % 6) }];
  }
  return packageTypeKeys.map((typeKey, position) => ({
    typeKey,
    count: 1 + position + (index % 4),
  }));
}

function inboundRow(index: number): InboundBoardRow {
  const packageCounts = packageCountsOf(index);
  const supplierIndex = index % suppliers.length;
  const supplier = suppliers[supplierIndex] ?? suppliers[0];
  const stage = inboundStages[index % inboundStages.length] ?? inboundStages[0];
  const hasExpectedReceipt = index % 7 !== 6;
  const hasGoodsReceipt = !hasExpectedReceipt || stage !== 'expected';
  const expectedArrivalDate = `2026-12-${String(1 + (index % 28)).padStart(2, '0')}`;
  // No instant lies after the sample business date, so a clock set to that date never sees a start in the future.
  const instantDate =
    expectedArrivalDate < dayBeforeSampleBusinessDate
      ? expectedArrivalDate
      : dayBeforeSampleBusinessDate;
  const instantOn = (time: string): string => `${instantDate}T${time}:00.000Z`;
  return {
    expectedReceiptId: hasExpectedReceipt ? sampleId(idKind.expectedReceipt, index) : null,
    expectedReceiptNumber: hasExpectedReceipt ? numberText('ER', index) : null,
    goodsReceiptId: hasGoodsReceipt ? sampleId(idKind.goodsReceipt, index) : null,
    goodsReceiptNumber: hasGoodsReceipt ? numberText('GRN', index) : null,
    supplier: { id: sampleId(idKind.supplier, supplierIndex), ...supplier },
    expectedArrivalDate,
    supplierDocumentRef: index % 4 === 3 ? null : numberText('DOC', index),
    vehicleRef: index % 5 === 4 ? null : numberText('VEH', index),
    lineCount: 1 + (index % 4),
    declaredUnitCount: packageCounts.reduce((total, entry) => total + entry.count, 0),
    purchaseOrderNumbers: hasExpectedReceipt
      ? [numberText('PO', index), numberText('PO', index + 100)].slice(0, 1 + (index % 2))
      : [],
    packageCounts,
    arrivedAt:
      hasExpectedReceipt && (stage !== 'expected' || index % 8 === 0) ? instantOn('07:40') : null,
    receivingStartedAt: stage === 'expected' ? null : instantOn('08:12'),
    confirmedAt: stage === 'confirmed' ? instantOn('11:05') : null,
    discrepancyCount: stage === 'expected' ? 0 : index % 3,
    isLate: stage === 'expected' && expectedArrivalDate < purchasingSampleBusinessDate,
    stage,
  };
}

/** The data behind `MemoryPurchasingReadApi`. Neutral words only: core knows no industry. */
export const purchasingSample: readonly InboundBoardRow[] = Array.from(
  { length: SAMPLE_ROW_COUNT },
  (_, index) => inboundRow(index + 1),
);

const poStatuses = ['draft', 'confirmed', 'cancelled', 'closed'] as const;
const poProgress = ['not_received', 'partly_received', 'fully_received'] as const;

function purchaseOrderRow(index: number): PurchaseOrderRow {
  const supplierIndex = index % suppliers.length;
  const supplier = suppliers[supplierIndex] ?? suppliers[0];
  const status = poStatuses[index % poStatuses.length] ?? 'draft';
  // A draft has never been received; confirmed and later orders cycle the progress values.
  const receiptProgress =
    status === 'draft' ? 'not_received' : (poProgress[index % poProgress.length] ?? 'not_received');
  return {
    id: sampleId(40, index),
    number: status === 'draft' ? null : numberText('PO', index),
    revision: 1,
    version: 1,
    supplier: { id: sampleId(idKind.supplier, supplierIndex), ...supplier },
    orderDate: `2026-11-${String(1 + (index % 28)).padStart(2, '0')}`,
    status,
    receiptProgress,
    lineCount: 1 + (index % 3),
    source: index % 4 === 0 ? null : { systemKey: 'oms', externalId: numberText('EXT', index) },
  };
}

/** 60 rows so the list screen needs Load more at the default page size of 50. */
export const purchaseOrderSample: readonly PurchaseOrderRow[] = Array.from(
  { length: 60 },
  (_, index) => purchaseOrderRow(index + 1),
);
