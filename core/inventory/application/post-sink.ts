import { inventoryCommandErrors, stockStatuses } from '@loomtiq/contracts';
import type { SourceDocument } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { locationTypeSchema, type VirtualLocationType } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import type { StockKeyDimensions } from '../domain/stock-key';
import { ensureVirtualLocation } from '../infra/location-repository';
import {
  internStockKeysInOrder,
  requireInternedKeyId,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { changeBalancesTogether } from './balance-changes';
import {
  lockAndReadUnitContents,
  refuseMovesIntoUnitsElsewhereOrFull,
  type MoveIntoPlacedKey,
} from './handling-unit-contents';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import type { PreparedMove } from './move-stock';
import {
  addingStep,
  dimensionsWithLocation,
  storeMoveLedger,
  takingStep,
  type MoveSession,
} from './move-stock';
import type { InventoryPorts } from './ports';
import type { PostingLookups } from './posting-lookups';
import { refuseExpiredStock, type UsedStock } from './refuse-expired-stock';

/** Shared body for scrap, general issue, ship and adjustment. */
export interface SinkCommand {
  readonly commandId: string;
  readonly businessDate: string;
  readonly note?: string;
  readonly reasonCode?: string;
  readonly sourceDocument?: SourceDocument | null;
  readonly lines: readonly {
    readonly stockKeyId: string;
    readonly quantity: { readonly value: string; readonly unit: string };
  }[];
}

export interface SinkContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** The virtual sink each outbound (or adjustment) type posts against. */
const sinkOfType: Record<string, VirtualLocationType> = {
  scrap: 'scrap',
  issue_general: 'consumption',
  ship: 'customer',
  adjustment: 'adjustment',
};

/** Sinks that use the stock up. Expired stock may still be scrapped, counted and corrected. */
const SINKS_THAT_USE_STOCK: readonly string[] = ['issue_general', 'ship'];

interface SinkLineDraft {
  readonly index: number;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: PreparedMove['base'];
  readonly physicalKey: Pick<StockKeyRecord, 'id' | 'locationId' | 'handlingUnitId'>;
  readonly sinkDimensions: StockKeyDimensions;
  readonly outbound: boolean;
}

interface PreparedSinkMove extends PreparedMove {
  /** Only the physical key changes balance; the virtual side holds none. */
  readonly balance: 'decrease_from' | 'increase_to';
  readonly physicalKey: SinkLineDraft['physicalKey'];
}

/** The units the posting adds to: only an inbound line's physical key gains stock. */
function unitsAddedTo(drafts: readonly SinkLineDraft[]): string[] {
  const unitIds = drafts.flatMap((draft) =>
    draft.outbound ? [] : (draft.physicalKey.handlingUnitId ?? []),
  );
  return [...new Set(unitIds)];
}

function movesIntoPlacedKeys(prepared: readonly PreparedSinkMove[]): MoveIntoPlacedKey[] {
  return prepared.map((move) => ({
    index: move.index,
    fromStockKeyId: move.fromStockKeyId,
    toStockKeyId: move.toStockKeyId,
    toHandlingUnitId: move.balance === 'increase_to' ? move.physicalKey.handlingUnitId : null,
    toLocationId: move.physicalKey.locationId,
    baseQuantity: move.base.baseQuantity.value,
  }));
}

function movementTypeOf(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

function sinkTypeOf(movementTypeKey: string): VirtualLocationType {
  const sink = sinkOfType[movementTypeKey];
  if (!sink) {
    throw new Error(`Movement type "${movementTypeKey}" has no sink location.`);
  }
  return sink;
}

function absoluteQuantity(quantity: { value: string; unit: string }) {
  return { value: plainString(parseDecimal(quantity.value).abs()), unit: quantity.unit };
}

type SinkSession = MoveSession & { readonly input: SinkCommand };

function prepareSinkLine(options: {
  session: SinkSession;
  context: SinkContext;
  type: MovementType;
  placed: {
    line: SinkCommand['lines'][number];
    index: number;
    sinkLocationId: string;
    sinkLocationType: VirtualLocationType;
    lookups: PostingLookups;
  };
}): SinkLineDraft {
  const { session, context, type, placed } = options;
  const { line, index, sinkLocationId, sinkLocationType, lookups } = placed;
  const field = `lines.${index}`;
  const { input } = session;
  const { key, item, place } = lookups.stockKeyWithPlace({
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  const status = z.enum(stockStatuses).parse(key.status);
  const placeSide = {
    locationId: place.id,
    locationType: locationTypeSchema.parse(place.locationType),
    status,
  };
  const sinkSide = { locationId: sinkLocationId, locationType: sinkLocationType, status };
  const outbound = type.key !== 'adjustment' || parseDecimal(line.quantity.value).isNegative();
  const [problem] = checkMovementLine(type, {
    from: outbound ? placeSide : sinkSide,
    to: outbound ? sinkSide : placeSide,
    reasonCode: input.reasonCode ?? null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
    if (problem.problem === 'route_not_allowed') {
      return refuseWith(
        inventoryCommandErrors.routeNotAllowed,
        `${field}.stockKeyId`,
        problem.value,
      );
    }
    return refuse(`${field}.stockKeyId`, problem.problem, problem.value);
  }
  const quantity = absoluteQuantity(line.quantity);
  const base = baseQuantityOf(lookups.unitCodes, { quantity, item, field });
  return {
    index,
    quantity,
    base,
    physicalKey: key,
    sinkDimensions: dimensionsWithLocation(key, sinkLocationId),
    outbound,
  };
}

async function finishSinkLines(
  session: MoveSession,
  drafts: readonly SinkLineDraft[],
): Promise<PreparedSinkMove[]> {
  const idsByIdentity = await internStockKeysInOrder(
    session.tx,
    session.stamp,
    drafts.map((draft) => draft.sinkDimensions),
  );
  return drafts.map((draft) => {
    const sinkStockKeyId = requireInternedKeyId(idsByIdentity, draft.sinkDimensions);
    return {
      index: draft.index,
      quantity: draft.quantity,
      base: draft.base,
      fromStockKeyId: draft.outbound ? draft.physicalKey.id : sinkStockKeyId,
      toStockKeyId: draft.outbound ? sinkStockKeyId : draft.physicalKey.id,
      balance: draft.outbound ? ('decrease_from' as const) : ('increase_to' as const),
      physicalKey: draft.physicalKey,
    };
  });
}

/**
 * Changes only the physical key's balance; the virtual sink never holds stock. A posting that
 * only adds stock needs no lock of its own first.
 */
async function applySinkBalances(
  session: MoveSession,
  branchId: string,
  prepared: readonly PreparedSinkMove[],
): Promise<void> {
  await changeBalancesTogether(
    session,
    branchId,
    prepared.map((move) => (move.balance === 'increase_to' ? addingStep(move) : takingStep(move))),
  );
}

/** What the ledger stored for a sink posting, in command line order. */
type StoredSinkMove = Awaited<ReturnType<typeof storeMoveLedger>>;

/**
 * Posts stock to a virtual sink (or from adjustment) with the lookups the caller already read:
 * units, keys, then balances on the physical side only, then the ledger, in one transaction. A key
 * in a unit gains stock only at the unit's place and within its room (ADR-0028 D5, D6).
 */
export async function postSinkLines(
  session: SinkSession,
  context: SinkContext,
  options: {
    type: string;
    command: SinkCommand;
    lookups: PostingLookups;
    /** How a refusal names expired stock of a line. Left out, by the line's stock key. */
    nameOfLine?: (index: number) => Omit<UsedStock, 'lotId'>;
  },
): Promise<StoredSinkMove> {
  const type = movementTypeOf(options.type);
  const sinkLocationType = sinkTypeOf(options.type);
  const sinkLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: sinkLocationType,
  });
  const { lookups } = options;
  const drafts = options.command.lines.map((line, index) =>
    prepareSinkLine({
      session,
      context,
      type,
      placed: { line, index, sinkLocationId, sinkLocationType, lookups },
    }),
  );
  if (SINKS_THAT_USE_STOCK.includes(options.type)) {
    const nameOfLine = options.nameOfLine ?? ((index) => ({ field: `lines.${index}.stockKeyId` }));
    const used = drafts.map(({ index, sinkDimensions }) => ({
      ...nameOfLine(index),
      lotId: sinkDimensions.lotId,
    }));
    await refuseExpiredStock(session, context, used);
  }
  const trees = await lockAndReadUnitContents(session.tx, unitsAddedTo(drafts));
  const prepared = await finishSinkLines(session, drafts);
  refuseMovesIntoUnitsElsewhereOrFull(
    trees,
    movesIntoPlacedKeys(prepared),
    context.ports.trackingDefinitions().handlingUnitTypes,
  );
  await applySinkBalances(session, context.branchId, prepared);
  const source = options.command.sourceDocument ?? null;
  return storeMoveLedger(session, {
    branchId: context.branchId,
    prepared,
    fields: {
      movementType: options.type,
      commandId: options.command.commandId,
      businessDate: options.command.businessDate,
      reasonCode: options.command.reasonCode ?? null,
      note: options.command.note ?? null,
      dispositionId: null,
      sourceDocumentType: source?.type ?? null,
      sourceDocumentId: source?.id ?? null,
      sourceDocumentCode: source?.code ?? null,
    },
  });
}
