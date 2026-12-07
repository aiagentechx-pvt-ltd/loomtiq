import { inboundStages, type InboundBoardRow } from '@loomtiq/contracts';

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
    receivingStartedAt:
      stage === 'expected'
        ? null
        : `2026-12-${String(1 + (index % 28)).padStart(2, '0')}T08:12:00.000Z`,
    isLate: stage === 'expected' && expectedArrivalDate < purchasingSampleBusinessDate,
    stage,
  };
}

/** The data behind `MemoryPurchasingReadApi`. Neutral words only: core knows no industry. */
export const purchasingSample: readonly InboundBoardRow[] = Array.from(
  { length: SAMPLE_ROW_COUNT },
  (_, index) => inboundRow(index + 1),
);
