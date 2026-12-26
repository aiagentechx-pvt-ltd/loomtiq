import { type ReceiveCommand, type ShortLifeWarning } from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { receiptStatus } from '../domain/receipt-status';
import { ensureVirtualLocation } from '../infra/location-repository';
import {
  findInspectionRequiredForItems,
  findTrackingDimensionsForItems,
} from '../infra/tracking-policy-repository';
import {
  asStockStatus,
  assertInboundVariantsBelong,
  increaseInboundBalances,
  prepareInboundLineBody,
  refuseMovementLineProblem,
  storeInboundLedger,
  type InboundLineDraft,
  type PostedInbound,
} from './create-stock';
import { lineUnitOf, resolveInboundUnits, type LineUnit } from './inbound-handling-units';
import type { StatedInflow } from './inbound-lot-facts';
import { lotIdOf, resolveInboundLots } from './inbound-lots';
import { finishInboundUnitLines } from './handling-unit-contents';
import { newQuantities, refuseTooManyDecimals } from './line-support';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { checkLifeAtReceipt } from './short-life-at-receipt';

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

function prepareLine(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
  placed: {
    line: ReceiveLine;
    index: number;
    supplierLocationId: string;
    lookups: PostingLookups;
    inspectionRequired: ReadonlyMap<string, boolean>;
    lotId: string | null;
    unit: LineUnit;
  },
): InboundLineDraft {
  const { line, index, supplierLocationId, lookups, inspectionRequired, lotId } = placed;
  const field = `lines.${index}`;
  const { input } = session;
  const item = lookups.activeItem(line.itemId, field);
  const target = lookups.branchTargetLocation({
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const receipt = receiptStatus({
    inspectionRequired: inspectionRequired.get(item.id) ?? null,
    holdForInspection: line.holdForInspection,
  });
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
    unitCodes: lookups.unitCodes,
    field,
    item,
    quantity: line.quantity,
    variantId: line.variantId,
    lotId,
    handlingUnitId: placed.unit?.id ?? null,
    branchId: context.branchId,
    status,
    statusReason: receipt.statusReason,
    fromLocationId: supplierLocationId,
    toLocationId: target.id,
  });
}

function refuseTooPreciseLines(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
  lookups: PostingLookups,
): Promise<void> {
  const check = { ...context, unitCodes: lookups.unitCodes };
  return refuseTooManyDecimals(session, check, newQuantities(session.input.lines, lookups));
}

function statedInflowOf(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
): StatedInflow {
  return {
    kind: 'receipt',
    businessDate: session.input.businessDate,
    readToday: () => context.ports.branchToday(session.tx, context.branchId),
  };
}

export interface PostedReceipt extends PostedInbound {
  /** The lines a person confirmed although their lot has little life left. */
  readonly shortLifeWarnings: readonly ShortLifeWarning[];
}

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
  const { lines } = session.input;
  const itemIds = lines.map((line) => line.itemId);
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: [],
    itemIds,
    locationIds: lines.map((line) => line.toLocationId),
  });
  await refuseTooPreciseLines(session, context, lookups);
  const inspectionRequired = await findInspectionRequiredForItems(session.tx, itemIds);
  const tracking = {
    definitions: context.ports.trackingDefinitions(),
    policies: await findTrackingDimensionsForItems(session.tx, itemIds),
  };
  const inflow = statedInflowOf(session, context);
  const resolved = await resolveInboundLots({ ...session, inflow }, tracking, lines);
  const shortLifeWarnings = await checkLifeAtReceipt(session, context, resolved.lotIds);
  const unitSession = { tx: session.tx, stamp: session.stamp, branchId: context.branchId };
  const { units, unitsMade } = await resolveInboundUnits(unitSession, tracking, lines);
  const drafts = lines.map((line, index) =>
    prepareLine(session, context, {
      line,
      index,
      supplierLocationId,
      lookups,
      inspectionRequired,
      lotId: lotIdOf(resolved.lotIds, index),
      unit: lineUnitOf(units, index),
    }),
  );
  const handlingUnitTypes = tracking.definitions.handlingUnitTypes;
  const prepared = await finishInboundUnitLines(session, drafts, { units, handlingUnitTypes });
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
  return { ...posted, lotsMade: resolved.lotsMade, unitsMade, shortLifeWarnings };
}
