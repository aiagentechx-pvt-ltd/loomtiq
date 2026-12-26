import { inventoryCommandErrors, type OpeningBalanceCommand } from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { ensureVirtualLocation } from '../infra/location-repository';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';
import { todayReaderOf } from './branch-today';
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
import { lotIdOf, resolveInboundLots } from './inbound-lots';
import { finishInboundUnitLines } from './handling-unit-contents';
import { newQuantities, refuseTooManyDecimals, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { namedByLot, refuseExpiredIntoProduction } from './refuse-expired-stock';

type OpeningLine = OpeningBalanceCommand['lines'][number];

const OPENING_BALANCE_KEY = 'opening_balance';

export interface OpeningContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

function refuseUnsupportedOpeningCost(lines: readonly OpeningLine[]): void {
  for (const [index, line] of lines.entries()) {
    if (line.unitCost !== undefined) {
      refuseWith(inventoryCommandErrors.notSupportedYet, `lines.${index}.unitCost`, 'unitCost');
    }
  }
}

function openingMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === OPENING_BALANCE_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${OPENING_BALANCE_KEY}" type.`);
  }
  return found;
}

function prepareLine(
  context: OpeningContext,
  placed: {
    line: OpeningLine;
    index: number;
    openingLocationId: string;
    lookups: PostingLookups;
    lotId: string | null;
    unit: LineUnit;
  },
): InboundLineDraft {
  const { line, index, openingLocationId, lookups, lotId } = placed;
  const field = `lines.${index}`;
  const item = lookups.activeItem(line.itemId, field);
  const target = lookups.branchTargetLocation({
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const status = asStockStatus(line.status);
  const [problem] = checkMovementLine(openingMovementType(), {
    from: { locationId: openingLocationId, locationType: 'opening', status },
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
      status,
    },
    reasonCode: null,
    sourceDocumentType: null,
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
    statusReason: null,
    fromLocationId: openingLocationId,
    toLocationId: target.id,
  });
}

/** The opening balance as `resolveInboundLots` reads it. */
function lotSessionOf(session: CommandSession<OpeningBalanceCommand>, context: OpeningContext) {
  const inflow = { kind: 'opening_balance' } as const;
  return { ...session, inflow, readToday: todayReaderOf(session, context) };
}

export type PostedOpening = PostedInbound;

/** Posts the opening balance in the command's transaction: keys, ledger, then balances. */
export async function postOpening(
  session: CommandSession<OpeningBalanceCommand>,
  context: OpeningContext,
): Promise<PostedOpening> {
  const openingLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'opening',
  });
  const openingVariantLines = session.input.lines.map((line, index) => ({
    itemId: line.itemId,
    variantId: line.variantId,
    field: `lines.${index}`,
  }));
  await assertInboundVariantsBelong(session.tx, openingVariantLines);
  const { lines } = session.input;
  refuseUnsupportedOpeningCost(lines);
  const itemIds = lines.map((line) => line.itemId);
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: [],
    itemIds,
    locationIds: lines.map((line) => line.toLocationId),
  });
  await refuseTooManyDecimals(
    session,
    { ...context, unitCodes: lookups.unitCodes },
    newQuantities(lines, lookups),
  );
  const tracking = {
    definitions: context.ports.trackingDefinitions(),
    policies: await findTrackingDimensionsForItems(session.tx, itemIds),
  };
  const resolved = await resolveInboundLots(lotSessionOf(session, context), tracking, lines);
  const unitSession = { tx: session.tx, stamp: session.stamp, branchId: context.branchId };
  const { units, unitsMade } = await resolveInboundUnits(unitSession, tracking, lines);
  const drafts = lines.map((line, index) =>
    prepareLine(context, {
      line,
      index,
      openingLocationId,
      lookups,
      lotId: lotIdOf(resolved.lotIds, index),
      unit: lineUnitOf(units, index),
    }),
  );
  await refuseExpiredIntoProduction(session, context, { lookups, drafts: namedByLot(drafts) });
  const handlingUnitTypes = tracking.definitions.handlingUnitTypes;
  const prepared = await finishInboundUnitLines(session, drafts, { units, handlingUnitTypes });
  const posted = await storeInboundLedger(session, {
    branchId: context.branchId,
    movementType: OPENING_BALANCE_KEY,
    commandId: session.input.commandId,
    businessDate: session.input.businessDate,
    note: session.input.note ?? null,
    sourceDocument: null,
    prepared,
  });
  await increaseInboundBalances(session, context.branchId, prepared);
  return { ...posted, lotsMade: resolved.lotsMade, unitsMade };
}
