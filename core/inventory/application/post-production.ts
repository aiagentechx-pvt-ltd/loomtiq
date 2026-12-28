import {
  stockStatuses,
  type ProductionReportCommand,
  type ProductionResult,
} from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { producedStatusReason } from '../domain/receipt-status';
import type { StockKeyDimensions } from '../domain/stock-key';
import type { StoredHandlingUnit } from '../infra/handling-unit-repository';
import { ensureVirtualLocation } from '../infra/location-repository';
import { internStockKeysInOrder, requireInternedKeyId } from '../infra/stock-key-repository';
import { changeBalancesTogether } from './balance-changes';
import {
  asStockStatus,
  assertInboundVariantsBelong,
  prepareInboundLineBody,
  refuseMovementLineProblem,
  type InboundLineDraft,
  type PreparedInboundLine,
} from './create-stock';
import { lockAndReadUnitContents } from './handling-unit-contents';
import { lineUnitOf, type LineUnit } from './inbound-handling-units';
import { lotIdOf, type MadeLot } from './inbound-lots';
import { baseQuantityOf } from './line-support';
import {
  addingStep,
  dimensionsWithLocation,
  storeMoveLedger,
  takingStep,
  type PreparedMove,
} from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { namedByLot, refuseExpiredIntoProduction } from './refuse-expired-stock';
import {
  PRODUCED_FIELD,
  namedUnitIds,
  refuseProducedIntoUnitsElsewhereOrFull,
  refuseTooPreciseProduction,
  resolveProducedLotsAndUnits,
} from './production-units';

const PRODUCTION_KEY = 'production';

type ConsumedLine = ProductionReportCommand['consumed'][number];
type ProducedLine = ProductionReportCommand['produced'][number];
type ProductionSession = CommandSession<ProductionReportCommand>;

export interface ProductionContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

interface ConsumedDraft {
  readonly kind: 'consumed';
  readonly index: number;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: PreparedMove['base'];
  readonly fromStockKeyId: string;
  readonly sinkDimensions: StockKeyDimensions;
  readonly quantityField: string;
}

interface PreparedConsumed extends PreparedMove {
  readonly kind: 'consumed';
}

interface ProducedDraft extends InboundLineDraft {
  readonly kind: 'produced';
  readonly index: number;
}

interface PreparedProduced extends PreparedInboundLine {
  readonly kind: 'produced';
  readonly index: number;
}

function productionMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === PRODUCTION_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${PRODUCTION_KEY}" type.`);
  }
  return found;
}

/** WIP at a production location → the branch's consumption sink (INV-T24 shape). */
function prepareConsumedLine(
  session: ProductionSession,
  context: ProductionContext,
  placed: {
    line: ConsumedLine;
    index: number;
    consumptionLocationId: string;
    type: MovementType;
    lookups: PostingLookups;
  },
): ConsumedDraft {
  const { line, index, consumptionLocationId, type, lookups } = placed;
  const field = `consumed.${index}`;
  const { key, item, place } = lookups.stockKeyWithPlace({
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  const status = z.enum(stockStatuses).parse(key.status);
  const [problem] = checkMovementLine(type, {
    from: {
      locationId: place.id,
      locationType: locationTypeSchema.parse(place.locationType),
      status,
    },
    to: { locationId: consumptionLocationId, locationType: 'consumption', status },
    reasonCode: null,
    sourceDocumentType: session.input.sourceDocument.type,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.stockKeyId`, problem);
  }
  const base = baseQuantityOf(lookups.unitCodes, {
    quantity: line.quantity,
    item,
    field,
  });
  return {
    kind: 'consumed',
    index,
    quantity: line.quantity,
    base,
    fromStockKeyId: key.id,
    sinkDimensions: dimensionsWithLocation(key, consumptionLocationId),
    quantityField: `${field}.quantity`,
  };
}

/** Production output virtual source → a physical key (INV-T25 shape). */
function prepareProducedLine(
  session: ProductionSession,
  context: ProductionContext,
  placed: {
    line: ProducedLine;
    /** Index in the command's produced array (for field names). */
    commandIndex: number;
    /** Line number index across the whole movement (consumed first). */
    ledgerIndex: number;
    outputLocationId: string;
    type: MovementType;
    lookups: PostingLookups;
    lotId: string | null;
    unit: LineUnit;
  },
): ProducedDraft {
  const { line, commandIndex, ledgerIndex, outputLocationId, type, lookups, lotId, unit } = placed;
  const field = `produced.${commandIndex}`;
  const item = lookups.activeItem(line.itemId, field);
  const target = lookups.branchTargetLocation({
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const status = asStockStatus(line.status);
  const [problem] = checkMovementLine(type, {
    from: { locationId: outputLocationId, locationType: 'production_output', status },
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
      status,
    },
    reasonCode: null,
    sourceDocumentType: session.input.sourceDocument.type,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.toLocationId`, problem);
  }
  const body = prepareInboundLineBody({
    unitCodes: lookups.unitCodes,
    field,
    item,
    quantity: line.quantity,
    variantId: line.variantId,
    lotId,
    handlingUnitId: unit?.id ?? null,
    branchId: context.branchId,
    status,
    statusReason: producedStatusReason(line),
    fromLocationId: outputLocationId,
    toLocationId: target.id,
  });
  return { kind: 'produced', index: ledgerIndex, ...body };
}

async function prepareProductionLines(
  session: ProductionSession,
  context: ProductionContext,
  places: {
    consumptionLocationId: string;
    outputLocationId: string;
    type: MovementType;
    lotIds: readonly (string | null)[];
    units: readonly LineUnit[];
  },
): Promise<{ consumed: ConsumedDraft[]; produced: ProducedDraft[] }> {
  const { consumed: consumedLines, produced: producedLines } = session.input;
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: consumedLines.map((line) => line.stockKeyId),
    itemIds: producedLines.map((line) => line.itemId),
    locationIds: producedLines.map((line) => line.toLocationId),
  });
  await refuseTooPreciseProduction(session, context, lookups);
  const consumed = consumedLines.map((line, index) =>
    prepareConsumedLine(session, context, {
      line,
      index,
      consumptionLocationId: places.consumptionLocationId,
      type: places.type,
      lookups,
    }),
  );
  const produced = producedLines.map((line, commandIndex) =>
    prepareProducedLine(session, context, {
      line,
      commandIndex,
      ledgerIndex: consumed.length + commandIndex,
      outputLocationId: places.outputLocationId,
      type: places.type,
      lookups,
      lotId: lotIdOf(places.lotIds, commandIndex),
      unit: lineUnitOf(places.units, commandIndex),
    }),
  );
  await refuseExpiredIntoProduction(session, context, {
    lookups,
    drafts: namedByLot(produced, PRODUCED_FIELD),
  });
  return { consumed, produced };
}

async function finishProductionLines(
  session: ProductionSession,
  drafts: { consumed: readonly ConsumedDraft[]; produced: readonly ProducedDraft[] },
): Promise<{ consumed: PreparedConsumed[]; produced: PreparedProduced[] }> {
  const wanted = [
    ...drafts.consumed.map((draft) => draft.sinkDimensions),
    ...drafts.produced.flatMap((draft) => [draft.fromDimensions, draft.toDimensions]),
  ];
  const idsByIdentity = await internStockKeysInOrder(session.tx, session.stamp, wanted);
  return {
    consumed: drafts.consumed.map((draft) => ({
      kind: 'consumed' as const,
      index: draft.index,
      quantity: draft.quantity,
      base: draft.base,
      fromStockKeyId: draft.fromStockKeyId,
      toStockKeyId: requireInternedKeyId(idsByIdentity, draft.sinkDimensions),
      quantityField: draft.quantityField,
    })),
    produced: drafts.produced.map((draft) => ({
      ...draft,
      fromStockKeyId: requireInternedKeyId(idsByIdentity, draft.fromDimensions),
      toStockKeyId: requireInternedKeyId(idsByIdentity, draft.toDimensions),
    })),
  };
}

/**
 * Changes only physical keys: takes consumed WIP, adds produced stock.
 * Virtual consumption and production_output hold keys but never balances.
 */
async function applyProductionBalances(
  session: ProductionSession,
  branchId: string,
  prepared: {
    consumed: readonly PreparedConsumed[];
    produced: readonly PreparedProduced[];
  },
): Promise<void> {
  await changeBalancesTogether(session, branchId, [
    ...prepared.consumed.map(takingStep),
    ...prepared.produced.map(addingStep),
  ]);
}

async function storeProductionLedger(
  session: ProductionSession,
  written: {
    branchId: string;
    consumed: readonly PreparedConsumed[];
    produced: readonly PreparedProduced[];
  },
): Promise<Omit<PostedProduction, 'lotsMade' | 'unitsMade'>> {
  const ledgerMoves: PreparedMove[] = [
    ...written.consumed,
    ...written.produced.map((entry) => ({
      index: entry.index,
      quantity: entry.quantity,
      base: entry.base,
      fromStockKeyId: entry.fromStockKeyId,
      toStockKeyId: entry.toStockKeyId,
    })),
  ];
  const source = session.input.sourceDocument;
  const stored = await storeMoveLedger(
    { tx: session.tx, stamp: session.stamp, actor: session.actor },
    {
      branchId: written.branchId,
      prepared: ledgerMoves,
      fields: {
        movementType: PRODUCTION_KEY,
        commandId: session.input.commandId,
        businessDate: session.input.businessDate,
        reasonCode: null,
        note: session.input.note ?? null,
        dispositionId: null,
        sourceDocumentType: source.type,
        sourceDocumentId: source.id,
        sourceDocumentCode: source.code,
      },
    },
  );
  const consumedCount = written.consumed.length;
  return {
    movementId: stored.movementId,
    lineIds: stored.lineIds,
    consumed: stored.lines.slice(0, consumedCount).map((entry) => ({
      lineId: entry.lineId,
      fromStockKeyId: entry.fromStockKeyId,
    })),
    produced: written.produced.map((entry, index) => {
      const storedLine = stored.lines[consumedCount + index];
      if (!storedLine) {
        throw new Error(`Production ledger missing produced line ${index}.`);
      }
      return {
        lineId: storedLine.lineId,
        itemId: entry.itemId,
        toStockKeyId: storedLine.toStockKeyId,
      };
    }),
  };
}

export interface PostedProduction {
  readonly movementId: string;
  readonly lineIds: string[];
  readonly consumed: ProductionResult['consumed'];
  readonly produced: ProductionResult['produced'];
  readonly lotsMade: readonly MadeLot[];
  readonly unitsMade: readonly StoredHandlingUnit[];
}

/** Posts consumption and output as one production movement in the command's transaction. */
export async function postProduction(
  session: ProductionSession,
  context: ProductionContext,
): Promise<PostedProduction> {
  const type = productionMovementType();
  const consumptionLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'consumption',
  });
  const outputLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'production_output',
  });
  await assertInboundVariantsBelong(
    session.tx,
    session.input.produced.map((line, index) => ({
      itemId: line.itemId,
      variantId: line.variantId,
      field: `produced.${index}`,
    })),
  );
  const resolved = await resolveProducedLotsAndUnits(session, context);
  const drafts = await prepareProductionLines(session, context, {
    consumptionLocationId,
    outputLocationId,
    type,
    lotIds: resolved.lotIds,
    units: resolved.units,
  });
  const trees = await lockAndReadUnitContents(session.tx, namedUnitIds(resolved.units));
  const prepared = await finishProductionLines(session, drafts);
  refuseProducedIntoUnitsElsewhereOrFull(trees, prepared, {
    consumptionLocationId,
    handlingUnitTypes: context.ports.trackingDefinitions().handlingUnitTypes,
  });
  await applyProductionBalances(session, context.branchId, prepared);
  const stored = await storeProductionLedger(session, {
    branchId: context.branchId,
    consumed: prepared.consumed,
    produced: prepared.produced,
  });
  return { ...stored, lotsMade: resolved.lotsMade, unitsMade: resolved.unitsMade };
}
