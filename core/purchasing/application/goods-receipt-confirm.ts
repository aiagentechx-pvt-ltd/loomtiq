import { permissionKey } from '@loomtiq/auth';
import {
  confirmGoodsReceiptSchema,
  documentNumberErrors,
  goodsReceiptResultSchema,
  packageWeightErrors,
  purchasingCommandErrors,
  receivedUnitErrors,
  type ConfirmGoodsReceiptInput,
  type CreateInspectionRequestInput,
  type GoodsReceiptResult,
  type ReceiveCommand,
} from '@loomtiq/contracts';
import { allocate } from '@loomtiq/numbering';
import type { AppDatabase } from '@loomtiq/db';
import {
  deriveCommandId,
  refuseUniqueViolation,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
  type WriteStamp,
} from '@loomtiq/write';
import { checkTolerance } from '../domain/receipt-tolerance';
import { differenceNeedsDiscrepancy } from '../domain/line-difference';
import { goodsReceiptApprove, goodsReceiptSave } from '../domain/permissions';
import { deriveUnloading } from '../domain/unloading-state';
import {
  findDiscrepancies,
  findGoodsReceiptLines,
  GOODS_RECEIPT_NUMBER_INDEX,
  moveGoodsReceipt,
  type GoodsReceiptRecord,
} from '../infra/goods-receipt-repository';
import {
  findDeclaredPackageLabels,
  findDeclaredPackages,
} from '../infra/declared-package-repository';
import { findPalletsOfReceipt, findReceivedUnitsOfReceipt } from '../infra/received-unit-queries';
import { findWeighingsOfReceipt } from '../infra/package-weight-queries';
import { findUnloadingEvents, lockGoodsReceipt } from '../infra/unloading-repository';
import { findOrderLines, type OrderLineRecord } from '../infra/purchase-order-repository';
import { acceptedLines, type AcceptedLine } from './accepted-lines';
import { heldLinesOf, type HeldLine } from './held-lines';
import { assertBranchInScope, invalid, refuseWith } from './errors';
import { loadDraft, staleDraft } from './goods-receipt-load';
import type { DatedCommandOptions, PurchasingCommandOptions } from './options';
import { stockAttributeOf } from './package-attribute-check';
import { isBeyondTolerance, latestByPackage } from './package-weighing-view';
import { rethrowOnReceiptLine, warningsByReceiptLine } from './receive-answer';
import {
  receiveLinesOf,
  type ReceiveLinesToPost,
  type ReceivedUnitToPost,
} from './received-unit-posting';
import { recordPart } from './part-record';
import { recordWaitingCharge } from './waiting-charge-record';

const GOODS_RECEIPT_NUMBER = 'goods_receipt';
const APPROVE = permissionKey(goodsReceiptApprove);
const needsDiscrepancy = 'A difference from the expected quantity needs a discrepancy.';

interface Approval {
  readonly granted: ReadonlySet<string>;
  readonly actorId: string;
  readonly lastSavedBy: string;
}

/** Everything that can stop a confirm, checked before a number is taken or stock is posted. */
function assertConfirmable(
  lines: readonly AcceptedLine[],
  orderLines: readonly OrderLineRecord[],
  approval: Approval,
): void {
  lines.forEach(({ line, discrepancies }, index) => {
    const field = `lines.${index}`;
    const orderLine = orderLines.find((candidate) => candidate.id === line.purchaseOrderLineId);
    if (orderLine?.orderStatus !== 'confirmed') {
      throw invalid(field, purchasingCommandErrors.purchaseOrderNotOpen.message);
    }
    if (orderLine.status !== 'open') {
      throw invalid(field, purchasingCommandErrors.purchaseOrderLineClosed.message);
    }
    const parts = discrepancies.map((entry) => ({
      kind: entry.kind,
      quantity: entry.quantityValue,
      disposition: entry.disposition,
    }));
    if (differenceNeedsDiscrepancy(line.expectedValue, line.countedValue, parts)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    if (checkTolerance(line.openValue, line.countedValue).needsApproval) {
      assertApproved(field, approval);
    }
  });
}

function assertApproved(field: string, approval: Approval): void {
  if (!approval.granted.has(APPROVE)) {
    throw invalid(field, purchasingCommandErrors.approvalRequired.message);
  }
  if (approval.actorId === approval.lastSavedBy) {
    throw invalid(field, purchasingCommandErrors.samePersonApproval.message);
  }
}

function receiveCommandOf(
  input: ConfirmGoodsReceiptInput,
  receipt: { id: string; businessDate: string },
  sent: { number: string; lines: ReceiveCommand['lines'] },
): ReceiveCommand {
  return {
    commandId: deriveCommandId(input.commandId, 'receive-stock'),
    businessDate: receipt.businessDate,
    sourceDocument: { type: 'goods_receipt', id: receipt.id, code: sent.number },
    lines: sent.lines,
  };
}

/**
 * The lot code the request itself names: the one lot of all the held units, or the line's. Units of
 * several lots share none, so the receipt's number and line stand in, as for a line with no lot. The
 * contract refuses a request that names one of several lots, or not the one they share
 * (`checkStockKeyLots`).
 */
function requestLotCode(held: HeldLine, receiptNumber: string): string {
  const { line } = held.line;
  const receiptLine = `${receiptNumber}-${line.lineNumber}`;
  const unitLotCodes = new Set(held.stockKeys.flatMap((key) => key.lotCode ?? []));
  if (unitLotCodes.size > 1) {
    return receiptLine;
  }
  const [sharedLotCode] = unitLotCodes;
  return sharedLotCode ?? line.lotCode ?? receiptLine;
}

function inspectionRequestOf(
  input: ConfirmGoodsReceiptInput,
  context: { receipt: GoodsReceiptRecord; number: string },
  held: HeldLine,
): CreateInspectionRequestInput {
  const { line } = held.line;
  return {
    commandId: deriveCommandId(input.commandId, `inspection-request:${line.id}`),
    kind: 'incoming',
    source: 'goods_receipt',
    sourceDocument: {
      module: 'purchasing',
      type: 'goods_receipt',
      id: context.receipt.id,
      lineId: line.id,
    },
    itemId: held.itemId,
    variantId: null,
    supplierId: context.receipt.supplierId,
    stockKeyId: held.stockKeyId,
    stockKeys: [...held.stockKeys],
    lot: {
      lotCode: requestLotCode(held, context.number),
      quantity: { value: held.quantityValue, unit: line.unit },
      units: [],
    },
    dueDate: null,
    priority: 'normal',
    previousRequestId: null,
    note: null,
  };
}

/** Holds the receipt row first, so a timer action cannot slip in between this read and the confirm. A timer that is running or paused must be completed first; one that never started is fine. */
async function assertUnloadingClosed(tx: AppDatabase, goodsReceiptId: string): Promise<void> {
  await lockGoodsReceipt(tx, goodsReceiptId);
  const { state } = deriveUnloading(await findUnloadingEvents(tx, goodsReceiptId));
  if (state === 'running' || state === 'paused') {
    throw invalid('unloading', purchasingCommandErrors.unloadingStillOpen.message);
  }
}

/** A package whose latest weighing is beyond tolerance needs a reason; weighing it again within tolerance clears the need. */
async function assertWeightReasonsGiven(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
): Promise<void> {
  if (receipt.expectedReceiptId === null) {
    return;
  }
  const unexplained = [...latestByPackage(await findWeighingsOfReceipt(tx, receipt.id)).values()]
    .filter((weighing) => isBeyondTolerance(weighing) && weighing.reasonCode === null)
    .map((weighing) => weighing.expectedReceiptUnitId);
  if (unexplained.length === 0) {
    return;
  }
  const { packages } = await findDeclaredPackages(tx, [receipt.expectedReceiptId]);
  const labels = packages.filter(({ id }) => unexplained.includes(id)).map(({ label }) => label);
  refuseWith(packageWeightErrors.reasonMissing, 'packages', labels.join(', '));
}

/** Loads the draft the client read, at the active branch, and refuses it unless every line may be confirmed. */
async function confirmableDraft(
  tx: AppDatabase,
  input: ConfirmGoodsReceiptInput,
  at: { branchId: string; confirmer: { granted: ReadonlySet<string>; actorId: string } },
) {
  const receipt = await loadDraft(tx, { ...input, branchId: at.branchId });
  await assertUnloadingClosed(tx, receipt.id);
  await assertWeightReasonsGiven(tx, receipt);
  const storedLines = await findGoodsReceiptLines(tx, receipt.id);
  const discrepancies = await findDiscrepancies(
    tx,
    storedLines.map((line) => line.id),
  );
  const lines = acceptedLines(storedLines, discrepancies);
  const orderLines = await findOrderLines(
    tx,
    at.branchId,
    storedLines.map((line) => line.purchaseOrderLineId),
  );
  assertConfirmable(lines, orderLines, { ...at.confirmer, lastSavedBy: receipt.lastSavedBy });
  const units = await receivedUnitsToPost(tx, receipt);
  return { receipt, lines, orderLines, units };
}

type PostedStock = Pick<GoodsReceiptResult, 'movementId' | 'shortLifeWarnings'>;

/** Posts the receive lines through the inventory port and opens one request for each line that landed on hold, covering all its held units. A refused request refuses the confirm, so everything rolls back. */
async function postStock(
  options: PurchasingCommandOptions,
  posting: {
    executeNested: CommandSession<unknown>['executeNested'];
    input: ConfirmGoodsReceiptInput;
    receipt: GoodsReceiptRecord;
    number: string;
    toPost: ReceiveLinesToPost;
  },
): Promise<PostedStock> {
  const { executeNested, input, receipt, number, toPost } = posting;
  if (toPost.lines.length === 0) {
    return { movementId: null, shortLifeWarnings: [] };
  }
  const received = await options.ports
    .receiveStock({
      executeNested,
      branchId: options.branchId,
      companyId: options.companyId,
      command: receiveCommandOf(input, receipt, { number, lines: toPost.lines }),
    })
    .catch((error: unknown) => rethrowOnReceiptLine(error, toPost));
  for (const held of heldLinesOf(received.lines, toPost)) {
    await options.ports.createInspectionRequest({
      executeNested,
      branchId: options.branchId,
      companyId: options.companyId,
      command: inspectionRequestOf(input, { receipt, number }, held),
    });
  }
  return {
    movementId: received.movementId,
    shortLifeWarnings: warningsByReceiptLine(received, toPost),
  };
}

/** The units scanned on the receipt, each with its pallet and the supplier's values before the measured ones. */
async function receivedUnitsToPost(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
): Promise<ReceivedUnitToPost[]> {
  const units = await findReceivedUnitsOfReceipt(tx, receipt.id);
  if (units.length === 0) {
    return [];
  }
  const pallets = await findPalletsOfReceipt(tx, receipt.id);
  const declared = await findDeclaredPackages(
    tx,
    receipt.expectedReceiptId === null ? [] : [receipt.expectedReceiptId],
  );
  const strays = units.filter(
    ({ expectedReceiptUnitId }) =>
      !declared.packages.some(({ id }) => id === expectedReceiptUnitId),
  );
  if (strays.length > 0) {
    const labels = await findDeclaredPackageLabels(
      tx,
      strays.map(({ expectedReceiptUnitId }) => expectedReceiptUnitId),
    );
    refuseWith(receivedUnitErrors.receivedUnitWithoutLine, 'units', labels.join(', '));
  }
  return units.map((unit) => {
    const pallet = pallets.find(({ code }) => code === unit.palletCode);
    const declaredPackage = declared.packages.find(({ id }) => id === unit.expectedReceiptUnitId);
    if (!pallet || !declaredPackage) {
      throw new Error('Received unit ' + unit.id + ' has no pallet or no declared package.');
    }
    const supplier = declared.attributes
      .filter((attribute) => attribute.expectedReceiptUnitId === declaredPackage.id)
      .map(stockAttributeOf);
    const measured = unit.attributes.map((row) => ({
      ...stockAttributeOf(row),
      source: 'measured' as const,
    }));
    return {
      code: unit.code,
      label: declaredPackage.label,
      typeKey: unit.typeKey,
      quantityValue: unit.quantityValue,
      quantityUnit: unit.quantityUnit,
      purchaseOrderLineId: unit.purchaseOrderLineId,
      pallet: { code: pallet.code, typeKey: pallet.typeKey },
      lotCode: declaredPackage.lotCode,
      attributes: [...supplier, ...measured],
    };
  });
}

interface Confirmation {
  readonly number: string;
  readonly movementId: string | null;
  readonly confirmedOn: string;
}

function confirmedAudit(receipt: GoodsReceiptRecord, confirmation: Confirmation): AuditedRow {
  const { number, movementId, confirmedOn } = confirmation;
  return {
    entity: 'goods_receipt',
    entityId: receipt.id,
    action: 'update',
    branchId: receipt.branchId,
    fields: [
      { field: 'status', before: receipt.status, after: 'confirmed' },
      { field: 'number', before: null, after: number },
      { field: 'movement_id', before: null, after: movementId },
      { field: 'confirmed_on', before: null, after: confirmedOn },
    ],
  };
}

async function storeConfirmation(
  tx: AppDatabase,
  input: { receipt: GoodsReceiptRecord; confirmation: Confirmation; stamp: WriteStamp },
): Promise<void> {
  const { receipt, confirmation, stamp } = input;
  const change = { status: 'confirmed', ...confirmation } as const;
  const written = await refuseUniqueViolation(
    moveGoodsReceipt(tx, { current: receipt, change, stamp }),
    {
      constraint: GOODS_RECEIPT_NUMBER_INDEX,
      refuse: () =>
        refuseWith(
          documentNumberErrors.numberTaken,
          'number',
          `${GOODS_RECEIPT_NUMBER} ${confirmation.number}`,
        ),
    },
  );
  if (written === 'conflict') {
    throw staleDraft(receipt);
  }
}

export function confirmGoodsReceiptCommand(
  options: DatedCommandOptions,
): CommandDefinition<ConfirmGoodsReceiptInput, GoodsReceiptResult> {
  return {
    module: 'purchasing',
    name: 'confirm_goods_receipt',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: confirmGoodsReceiptSchema,
    commandId: (input) => input.commandId,
    resultSchema: goodsReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp, actor, executeNested }) => {
      assertBranchInScope(scope, options.branchId);
      const { receipt, lines, orderLines, units } = await confirmableDraft(tx, input, {
        branchId: options.branchId,
        confirmer: { granted: options.granted, actorId: actor.id },
      });
      const itemIdByOrderLine = new Map(orderLines.map((line) => [line.id, line.itemId]));
      const toPost = receiveLinesOf({
        lines,
        items: itemIdByOrderLine,
        trackedByLot: await options.ports.itemsTrackedByLot(tx, [
          ...new Set(itemIdByOrderLine.values()),
        ]),
        units,
        shortLifeConfirmedLineIds: new Set(input.shortLifeConfirmedLineIds),
      });
      const { number } = await allocate(tx, {
        companyId: options.companyId,
        documentType: GOODS_RECEIPT_NUMBER,
      });
      const { movementId, shortLifeWarnings } = await postStock(options, {
        executeNested,
        input,
        receipt,
        number,
        toPost,
      });
      const confirmation = { number, movementId, confirmedOn: options.businessDate };
      await storeConfirmation(tx, { receipt, confirmation, stamp });
      const chargeAudit = await recordWaitingCharge(options, tx, { receipt, stamp });
      const progressAudit = await recordPart(tx, receipt, stamp);
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          version: receipt.version + 1,
          status: 'confirmed',
          movementId,
          shortLifeWarnings,
        },
        auditedRows: [confirmedAudit(receipt, confirmation), ...chargeAudit, ...progressAudit],
      };
    },
  };
}
