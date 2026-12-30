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
import { goodsReceiptSave } from '../domain/permissions';
import { deriveUnloading } from '../domain/unloading-state';
import { sumOpenClaims } from '../infra/claim-repository';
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
import { acceptedLines } from './accepted-lines';
import { settleReplacedClaims } from './claim-replacement';
import { findClosedShortages } from './closed-shortages';
import { assertConfirmable } from './confirmable-lines';
import { heldLinesOf, type HeldLine } from './held-lines';
import { assertBranchInScope, invalid, refuseWith } from './errors';
import { loadDraft, staleDraft } from './goods-receipt-load';
import { lockQuantitiesOfNow, recordJudgedQuantities } from './judged-quantities';
import type { DatedCommandOptions, PurchasingCommandOptions } from './options';
import { stockAttributeOf } from './package-attribute-check';
import { isBeyondTolerance, latestByPackage } from './package-weighing-view';
import { rethrowOnReceiptLine, warningsByReceiptLine } from './receive-answer';
import {
  receiveLinesOf,
  type ReceiveLinesToPost,
  type ReceivedUnitToPost,
} from './received-unit-posting';
import { recordConfirmed } from './part-record';
import { stillExpectedOf } from './still-expected';

const GOODS_RECEIPT_NUMBER = 'goods_receipt';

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
  at: {
    branchId: string;
    confirmer: { granted: ReadonlySet<string>; actorId: string; name: string };
    stamp: WriteStamp;
  },
) {
  const receipt = await loadDraft(tx, { ...input, branchId: at.branchId });
  await assertUnloadingClosed(tx, receipt.id);
  await assertWeightReasonsGiven(tx, receipt);
  const storedLines = await findGoodsReceiptLines(tx, receipt.id);
  const discrepancies = await findDiscrepancies(
    tx,
    storedLines.map((line) => line.id),
  );
  // Lock order: goods receipt, expected receipt, order lines, claims. Another order can deadlock.
  const stillExpected = await stillExpectedOf(tx, receipt);
  const locked = await lockQuantitiesOfNow(tx, {
    branchId: at.branchId,
    lines: storedLines,
    stillExpected,
  });
  const { orderLines } = locked;
  const lines = acceptedLines(locked.lines, discrepancies);
  const closedShortages = await findClosedShortages(tx, receipt, lines);
  // Before what can be claimed is judged, so a replacement that falls short can be claimed again.
  const settledAudit = await settleReplacedClaims(tx, { ...at, goodsReceiptId: receipt.id, lines });
  const openClaims = await sumOpenClaims(
    tx,
    orderLines.map(({ id }) => id),
  );
  assertConfirmable(
    lines,
    { orderLines, stillExpected, closedShortages, openClaims },
    { ...at.confirmer, lastSavedBy: receipt.lastSavedBy },
  );
  const units = await receivedUnitsToPost(tx, receipt);
  return {
    receipt,
    lines,
    orderLines,
    units,
    settledAudit,
    judged: { before: storedLines, lines: locked.lines },
  };
}

async function linesToPost(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  draft: Pick<Awaited<ReturnType<typeof confirmableDraft>>, 'lines' | 'orderLines' | 'units'> & {
    input: ConfirmGoodsReceiptInput;
  },
): Promise<ReceiveLinesToPost> {
  const { lines, orderLines, units, input } = draft;
  const items = new Map(orderLines.map((line) => [line.id, line.itemId]));
  return receiveLinesOf({
    lines,
    items,
    trackedByLot: await options.ports.itemsTrackedByLot(tx, [...new Set(items.values())]),
    units,
    shortLifeConfirmedLineIds: new Set(input.shortLifeConfirmedLineIds),
  });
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
      const draft = await confirmableDraft(tx, input, {
        branchId: options.branchId,
        confirmer: { granted: options.granted, actorId: actor.id, name: actor.label },
        stamp,
      });
      const { receipt, lines, judged, settledAudit } = draft;
      const toPost = await linesToPost(options, tx, { ...draft, input });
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
      const judgedAudit = await recordJudgedQuantities(tx, receipt, { ...judged, stamp });
      const confirmation = { number, movementId, confirmedOn: options.businessDate };
      await storeConfirmation(tx, { receipt, confirmation, stamp });
      const confirmedAuditRows = await recordConfirmed(options, tx, { receipt, lines, stamp });
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          version: receipt.version + 1,
          status: 'confirmed',
          movementId,
          shortLifeWarnings,
        },
        auditedRows: [
          confirmedAudit(receipt, confirmation),
          ...settledAudit,
          ...judgedAudit,
          ...confirmedAuditRows,
        ],
      };
    },
  };
}
