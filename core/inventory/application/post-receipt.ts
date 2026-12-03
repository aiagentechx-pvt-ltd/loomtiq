import { inventoryCommandErrors, type ReceiveCommand } from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { receiptStatus } from '../domain/receipt-status';
import { ensureVirtualLocation } from '../infra/location-repository';
import { findInspectionRequired } from '../infra/tracking-policy-repository';
import {
  asStockStatus,
  assertInboundVariantsBelong,
  finishInboundLines,
  increaseInboundBalances,
  loadActiveItemCopy,
  loadBranchTargetLocation,
  prepareInboundLineBody,
  refuseMovementLineProblem,
  storeInboundLedger,
  type InboundLineDraft,
  type PostedInbound,
} from './create-stock';
import { refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

type ReceiveLine = ReceiveCommand['lines'][number];

const RECEIPT_KEY = 'receipt';

export interface ReceiptContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

function receiptMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === RECEIPT_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${RECEIPT_KEY}" type.`);
  }
  return found;
}

async function prepareLine(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
  placed: { line: ReceiveLine; index: number; supplierLocationId: string },
): Promise<InboundLineDraft> {
  const { line, index, supplierLocationId } = placed;
  const field = `lines.${index}`;
  const { tx, input } = session;
  if (line.lot !== undefined || line.handlingUnit !== undefined) {
    refuseWith(inventoryCommandErrors.notSupportedYet, `${field}.lot`, 'lot or handling unit');
  }
  const item = await loadActiveItemCopy(tx, line.itemId, field);
  const target = await loadBranchTargetLocation(tx, {
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const receipt = receiptStatus(await findInspectionRequired(tx, item.id));
  const status = asStockStatus(receipt.status);
  const [problem] = checkMovementLine(receiptMovementType(), {
    from: { locationId: supplierLocationId, locationType: 'supplier', status },
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
      status,
    },
    reasonCode: null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.toLocationId`, problem);
  }
  return prepareInboundLineBody({
    tx,
    ports: context.ports,
    field,
    item,
    quantity: line.quantity,
    variantId: line.variantId,
    branchId: context.branchId,
    status,
    statusReason: receipt.statusReason,
    fromLocationId: supplierLocationId,
    toLocationId: target.id,
  });
}

export type PostedReceipt = PostedInbound;

/** Posts the whole receipt in the command's transaction: keys, ledger, then balances. */
export async function postReceipt(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
): Promise<PostedReceipt> {
  const supplierLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'supplier',
  });
  await assertInboundVariantsBelong(
    session.tx,
    session.input.lines.map((line, index) => ({
      itemId: line.itemId,
      variantId: line.variantId,
      field: `lines.${index}`,
    })),
  );
  const drafts: InboundLineDraft[] = [];
  for (const [index, line] of session.input.lines.entries()) {
    drafts.push(await prepareLine(session, context, { line, index, supplierLocationId }));
  }
  const prepared = await finishInboundLines(session, drafts);
  const posted = await storeInboundLedger(session, {
    branchId: context.branchId,
    movementType: RECEIPT_KEY,
    commandId: session.input.commandId,
    businessDate: session.input.businessDate,
    note: session.input.note ?? null,
    sourceDocument: session.input.sourceDocument ?? null,
    prepared,
  });
  await increaseInboundBalances(session, context.branchId, prepared);
  return posted;
}
