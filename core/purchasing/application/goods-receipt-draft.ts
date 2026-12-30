import { permissionKey } from '@loomtiq/auth';
import {
  goodsReceiptResultSchema,
  inventoryCommandErrors,
  purchasingCommandErrors,
  saveGoodsReceiptDraftSchema,
  type GoodsReceiptResult,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { CommandDefinition, WriteStamp } from '@loomtiq/write';
import { acceptedQuantity } from '../domain/accepted-quantity';
import { goodsReceiptSave } from '../domain/permissions';
import {
  removalFields,
  removedDiscrepancies,
  type AuditedRemoval,
} from '../domain/removed-discrepancies';
import {
  findExpectedReceiptForUpdate,
  type ExpectedReceiptStatus,
} from '../infra/expected-receipt-repository';
import {
  findDiscrepancies,
  findGoodsReceiptLines,
  findOpenDraftId,
  GOODS_RECEIPT_LINE_PRIMARY_KEY,
  insertGoodsReceipt,
  replaceGoodsReceiptDraft,
  type NewGoodsReceiptLine,
} from '../infra/goods-receipt-repository';
import { findOrderLines } from '../infra/purchase-order-repository';
import { findOrderLineHeads } from '../infra/read-queries';
import { openQuantities } from './accepted-lines';
import { replacementsOfDraft } from './claim-replacement';
import { assertBranchInScope, invalid } from './errors';
import { loadDraft, loadOpenDraft, staleDraft } from './goods-receipt-load';
import { assertExpectedReceiptKept } from './goods-receipt-draft-units';
import { attachDraftPhotos } from './goods-receipt-photos';
import { orderLineRefusal } from './expected-receipt';
import { assertKeptOpenFits } from './kept-open-check';
import type { DatedCommandOptions, PurchasingCommandOptions } from './options';
import { requireStillExpectedByOrderLine, type StillExpectedByOrderLine } from './still-expected';
import { refuseStoredLineId } from './stored-line-id';

type DraftInput = SaveGoodsReceiptDraftInput;

const VOIDED: ExpectedReceiptStatus = 'voided';
const locationMissing = 'The location was not found.';
const expectedReceiptMissing = 'The expected receipt was not found.';

/** Refuses what the demo slice does not keep: received units. */
function assertSupportedLine(line: DraftInput['lines'][number], index: number): void {
  if (line.units.length > 0) {
    throw invalid(`lines.${index}.units`, inventoryCommandErrors.notSupportedYet.message);
  }
}

/** Only the value of a discrepancy is stored, so another unit would be read as the unit of the count. */
function assertDiscrepancyUnits(line: DraftInput['lines'][number], index: number): void {
  const { unit } = line.countedQuantity;
  line.discrepancies.forEach(({ quantity }, discrepancyIndex) => {
    if (quantity.unit !== unit) {
      throw invalid(
        `lines.${index}.discrepancies.${discrepancyIndex}.quantity`,
        `A discrepancy needs the unit of its count, ${unit}. This one is in ${quantity.unit}.`,
      );
    }
  });
}

/**
 * Only an expected receipt of this branch that is not voided and still expects something can be
 * received against. The row is held until the draft is stored. Answers what is still expected on it:
 * nothing for a goods receipt without an expected receipt.
 */
async function assertExpectedReceiptUsable(
  tx: AppDatabase,
  expectedReceiptId: string | null,
  branchId: string,
): Promise<StillExpectedByOrderLine> {
  if (expectedReceiptId === null) {
    return new Map();
  }
  const expected = await findExpectedReceiptForUpdate(tx, expectedReceiptId);
  if (!expected || expected.branchId !== branchId) {
    throw invalid('expectedReceiptId', expectedReceiptMissing);
  }
  if (expected.status === VOIDED) {
    throw invalid('expectedReceiptId', purchasingCommandErrors.expectedReceiptVoided.message);
  }
  return requireStillExpectedByOrderLine(tx, expectedReceiptId);
}

/**
 * One open draft per expected receipt, for a new draft and for a re-save that moves a draft onto
 * another expected receipt. The expected receipt row lock from assertExpectedReceiptUsable makes two
 * clerks wait in turn. The goods receipt row is locked before it, and a void locks only the expected
 * receipt, so the two cannot deadlock. A re-save that keeps its expected receipt, or is stale, is
 * not checked here: a stale one gets the version conflict.
 */
async function assertNoOpenDraft(
  tx: AppDatabase,
  input: DraftInput,
  branchId: string,
): Promise<void> {
  if (input.expectedReceiptId === null) {
    return;
  }
  if (input.goodsReceiptId !== null) {
    const current = await loadOpenDraft(tx, input.goodsReceiptId, branchId);
    const isStale = current.version !== input.expectedVersion;
    if (isStale || current.expectedReceiptId === input.expectedReceiptId) {
      return;
    }
  }
  if ((await findOpenDraftId(tx, input.expectedReceiptId)) !== null) {
    throw invalid('expectedReceiptId', purchasingCommandErrors.draftAlreadyOpen.message);
  }
}

/**
 * The refusals that need no line: units already scanned or a package flagged, an unusable expected
 * receipt, another open draft. Answers what is still expected.
 */
async function assertSaveAllowed(
  tx: AppDatabase,
  input: DraftInput,
  branchId: string,
): Promise<StillExpectedByOrderLine> {
  await assertExpectedReceiptKept(tx, input, branchId);
  const stillExpected = await assertExpectedReceiptUsable(tx, input.expectedReceiptId, branchId);
  await assertNoOpenDraft(tx, input, branchId);
  return stillExpected;
}

function discrepanciesOf(line: DraftInput['lines'][number]): NewGoodsReceiptLine['discrepancies'] {
  return line.discrepancies.map((entry) => ({
    kind: entry.kind,
    quantityValue: entry.quantity.value,
    reasonCode: entry.reasonCode,
    disposition: entry.disposition,
    note: entry.note,
    photoFileIds: [...new Set(entry.photoFileIds)],
  }));
}

/** Checks the supplier, locations and order lines; returns the lines ready to store. */
async function checkedLines(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  draft: { input: DraftInput; stillExpected: StillExpectedByOrderLine },
): Promise<NewGoodsReceiptLine[]> {
  const { input, stillExpected } = draft;
  const { ports } = options;
  const suppliers = await ports.lookupSuppliers(tx, [input.supplierId]);
  if (suppliers.get(input.supplierId)?.active !== true) {
    throw invalid('supplierId', purchasingCommandErrors.supplierInactive.message);
  }
  const locations = await ports.lookupLocations(
    tx,
    input.lines.map((line) => line.toLocationId),
  );
  const orderLineIds = input.lines.map((line) => line.purchaseOrderLineId);
  const orderLines = await findOrderLines(tx, options.branchId, orderLineIds);
  const open = await openQuantities(tx, orderLines);
  const replacements = await replacementsOfDraft(tx, { ...input, branchId: options.branchId });
  return input.lines.map((line, index) => {
    assertSupportedLine(line, index);
    assertDiscrepancyUnits(line, index);
    const orderLine = orderLines.find((candidate) => candidate.id === line.purchaseOrderLineId);
    const refusal = orderLineRefusal(orderLine, input.supplierId, line.countedQuantity.unit);
    if (!orderLine || refusal !== null) {
      const message = refusal ?? purchasingCommandErrors.purchaseOrderNotOpen.message;
      throw invalid(`lines.${index}.purchaseOrderLineId`, message);
    }
    if (!locations.has(line.toLocationId)) {
      throw invalid(`lines.${index}.toLocationId`, locationMissing);
    }
    const openValue = open.get(orderLine.id) ?? '0';
    const discrepancies = discrepanciesOf(line);
    const expectedValue = stillExpected.get(orderLine.id) ?? openValue;
    return {
      id: line.lineId ?? uuidv7(),
      lineNumber: index + 1,
      purchaseOrderLineId: orderLine.id,
      expectedValue,
      openValue,
      countedValue: line.countedQuantity.value,
      acceptedValue: acceptedQuantity(
        line.countedQuantity.value,
        discrepancies.map((entry) => ({ ...entry, quantity: entry.quantityValue })),
      ),
      unit: orderLine.unit,
      toLocationId: line.toLocationId,
      lotCode: line.lot?.code ?? null,
      lotManufactureDate: line.lot?.manufactureDate ?? null,
      lotExpiryDate: line.lot?.expiryDate ?? null,
      discrepancies,
      replacements: replacements[index] ?? [],
    };
  });
}

/** Inserts a new draft or replaces the one the client read; returns the stored version. */
async function persistDraft(
  tx: AppDatabase,
  target: { id: string; branchId: string },
  draft: {
    input: DraftInput;
    header: Parameters<typeof replaceGoodsReceiptDraft>[1]['header'];
    lines: NewGoodsReceiptLine[];
    stamp: WriteStamp;
  },
): Promise<number> {
  const { input, header, lines, stamp } = draft;
  if (input.goodsReceiptId === null) {
    await insertGoodsReceipt(tx, { receipt: { ...header, ...target }, lines, stamp });
    return 1;
  }
  const current = await loadDraft(tx, {
    goodsReceiptId: target.id,
    branchId: target.branchId,
    expectedVersion: input.expectedVersion,
  });
  const written = await replaceGoodsReceiptDraft(tx, { current, header, lines, stamp });
  if (written === 'conflict') {
    throw staleDraft(current);
  }
  return current.version + 1;
}

/** A client may choose a line id, so the primary key decides whether it is already stored. */
async function persistDraftOrRefuse(
  tx: AppDatabase,
  target: Parameters<typeof persistDraft>[1],
  draft: Parameters<typeof persistDraft>[2],
): Promise<number> {
  try {
    return await persistDraft(tx, target, draft);
  } catch (error) {
    refuseStoredLineId(error, GOODS_RECEIPT_LINE_PRIMARY_KEY);
    throw error;
  }
}

/**
 * The discrepancies this save takes off the stored draft or changes, each with its order and line
 * number, as the receiving page names the line. Read before the lines are replaced.
 */
async function removedBySave(
  tx: AppDatabase,
  goodsReceiptId: string | null,
  lines: readonly NewGoodsReceiptLine[],
): Promise<AuditedRemoval[]> {
  if (goodsReceiptId === null) {
    return [];
  }
  const storedLines = await findGoodsReceiptLines(tx, goodsReceiptId);
  const stored = await findDiscrepancies(
    tx,
    storedLines.map((line) => line.id),
  );
  const recorded = storedLines.map((line) => ({
    ...line,
    discrepancies: stored.filter((entry) => entry.goodsReceiptLineId === line.id),
  }));
  const removed = removedDiscrepancies(recorded, lines);
  const heads = await findOrderLineHeads(
    tx,
    removed.map((entry) => entry.purchaseOrderLineId),
  );
  return removed.map(({ purchaseOrderLineId, ...entry }) => {
    const head = heads.find(({ id }) => id === purchaseOrderLineId);
    return {
      orderNumber: head?.orderNumber ?? null,
      orderLineNumber: head?.lineNumber ?? null,
      ...entry,
    };
  });
}

/**
 * The note is audited only by a save that carries one, because any other leaves it as it is. Replaced
 * claims and removed discrepancies are audited only when there are some.
 */
function auditedFields(
  input: DraftInput,
  save: { businessDate: string; removed: readonly AuditedRemoval[] },
) {
  const namedClaims = input.lines.flatMap((line) => line.replacesClaims ?? []).length;
  return [
    { field: 'supplier_id', after: input.supplierId },
    { field: 'business_date', after: save.businessDate },
    { field: 'line_count', after: input.lines.length },
    ...(input.note === undefined ? [] : [{ field: 'note', after: input.note }]),
    ...(namedClaims === 0 ? [] : [{ field: 'replaced_claim_count', after: namedClaims }]),
    ...removalFields(save.removed),
  ];
}

export function saveGoodsReceiptDraftCommand(
  options: DatedCommandOptions,
): CommandDefinition<DraftInput, GoodsReceiptResult> {
  return {
    module: 'purchasing',
    name: 'save_goods_receipt_draft',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: saveGoodsReceiptDraftSchema,
    commandId: (input) => input.commandId,
    resultSchema: goodsReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp, actor, auth }) => {
      assertBranchInScope(scope, options.branchId);
      const stillExpected = await assertSaveAllowed(tx, input, options.branchId);
      const lines = await checkedLines(options, tx, { input, stillExpected });
      assertKeptOpenFits(lines, stillExpected);
      const header = {
        supplierId: input.supplierId,
        expectedReceiptId: input.expectedReceiptId,
        businessDate: options.businessDate,
        deliveryNoteRef: input.deliveryNoteRef,
        vehicleRef: input.vehicleRef,
        note: input.note,
        saverName: actor.label,
        saverId: actor.id,
      };
      const id = input.goodsReceiptId ?? uuidv7();
      await attachDraftPhotos(tx, { auth, goodsReceiptId: id, draft: input });
      const removed = await removedBySave(tx, input.goodsReceiptId, lines);
      const version = await persistDraftOrRefuse(
        tx,
        { id, branchId: options.branchId },
        { input, header, lines, stamp },
      );
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: id,
          version,
          status: 'draft',
          movementId: null,
          shortLifeWarnings: [],
        },
        auditedRows: [
          {
            entity: 'goods_receipt',
            entityId: id,
            action: input.goodsReceiptId === null ? 'insert' : 'update',
            branchId: options.branchId,
            fields: auditedFields(input, { businessDate: header.businessDate, removed }),
          },
        ],
      };
    },
  };
}
