import {
  inventoryCommandErrors,
  stockStatuses,
  type MovementResult,
  type ReverseCommand,
} from '@loomtiq/contracts';
import {
  isUniqueViolationOn,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandSession,
} from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema, virtualLocationTypes } from '../domain/location-type';
import {
  checkMovementLine,
  coreMovementTypes,
  type MovementType,
} from '../domain/movement-type';
import {
  findMovementWithLines,
  type MovementLineRecord,
  type MovementRecord,
} from '../infra/ledger-repository';
import { decreaseBalanceUnreserved, increaseBalance } from '../infra/posting.sql-escape';
import { refuseMovementLineProblem } from './create-stock';
import {
  handlingUnitOfKey,
  lockAndReadUnitContents,
  refuseMovesIntoUnitsElsewhereOrFull,
  type MoveIntoPlacedKey,
} from './handling-unit-contents';
import { refuseWith } from './line-support';
import {
  refuseInsufficientStock,
  storeMoveLedger,
  type PreparedMove,
} from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

const REVERSAL_KEY = 'reversal';
const REVERSAL_ONCE_INDEX = 'movement_reversal_once_uidx';
const conversionTiers = ['same', 'standard', 'item'] as const;
const virtualTypes = new Set<string>(virtualLocationTypes);

type ReverseSession = CommandSession<ReverseCommand>;
type StockStatus = (typeof stockStatuses)[number];
type PlaceType = ReturnType<typeof locationTypeSchema.parse>;

export interface ReverseContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

interface LineEnd {
  readonly locationId: string;
  readonly locationType: PlaceType;
  readonly status: StockStatus;
}

interface PreparedReversalMove extends PreparedMove {
  /** Only physical keys change balance; virtual ends hold none. */
  readonly balanceFrom: boolean;
  readonly balanceTo: boolean;
  readonly toLocationId: string;
}

function movementTypeOf(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

function refuseReversal(movementId: string): never {
  return refuseWith(inventoryCommandErrors.reversalNotAllowed, 'movementId', movementId);
}

function assertReversible(original: MovementRecord): MovementType {
  if (original.reversalOf !== null || original.movementType === REVERSAL_KEY) {
    return refuseReversal(original.id);
  }
  if (original.sourceDocumentType !== null || original.dispositionId !== null) {
    return refuseReversal(original.id);
  }
  const type = movementTypeOf(original.movementType);
  if (!type.reversible) {
    return refuseReversal(original.id);
  }
  return type;
}

/**
 * Status, location, reason and source use the mirror ends. Route uses the original
 * orientation: unidirectional types (scrap, put-away) have no reverse route, but a
 * posted original already passed that check.
 */
function checkMirrorLine(
  type: MovementType,
  original: MovementRecord,
  ends: { from: LineEnd; to: LineEnd },
): void {
  const shared = {
    reasonCode: original.reasonCode,
    sourceDocumentType: original.sourceDocumentType,
  };
  const mirrorProblems = checkMovementLine(type, { ...ends, ...shared });
  const originalRouteOk =
    checkMovementLine(type, {
      from: ends.to,
      to: ends.from,
      ...shared,
    }).find((problem) => problem.problem === 'route_not_allowed') === undefined;
  const problem = mirrorProblems.find((entry) => {
    if (entry.problem !== 'route_not_allowed') {
      return true;
    }
    return !originalRouteOk;
  });
  if (problem) {
    refuseMovementLineProblem('movementId', problem);
  }
}

function loadKeyEnd(
  lookups: PostingLookups,
  stockKeyId: string,
  movementId: string,
): LineEnd & { virtual: boolean } {
  const key = lookups.stockKey(stockKeyId);
  if (!key) {
    throw new Error(`Movement ${movementId} names stock key ${stockKeyId}, which is not visible.`);
  }
  const place = lookups.location(key.locationId);
  if (!place) {
    throw new Error(`Stock key ${stockKeyId} names a location that is not visible.`);
  }
  const locationType = locationTypeSchema.parse(place.locationType);
  return {
    locationId: place.id,
    locationType,
    status: z.enum(stockStatuses).parse(key.status),
    virtual: virtualTypes.has(locationType),
  };
}

function prepareMirrorLine(prepared: {
  original: MovementRecord;
  type: MovementType;
  line: MovementLineRecord;
  baseUnit: string;
  lookups: PostingLookups;
}): PreparedReversalMove {
  const { original, type, line, baseUnit, lookups } = prepared;
  const index = line.lineNumber - 1;
  const fromEnd = loadKeyEnd(lookups, line.toStockKeyId, original.id);
  const toEnd = loadKeyEnd(lookups, line.fromStockKeyId, original.id);
  checkMirrorLine(type, original, {
    from: {
      locationId: fromEnd.locationId,
      locationType: fromEnd.locationType,
      status: fromEnd.status,
    },
    to: {
      locationId: toEnd.locationId,
      locationType: toEnd.locationType,
      status: toEnd.status,
    },
  });
  return {
    index,
    quantity: { value: line.quantityValue, unit: line.quantityUnit },
    base: {
      baseQuantity: { value: line.baseQuantity, unit: baseUnit },
      tier: z.enum(conversionTiers).parse(line.conversionTier),
      factor: line.conversionFactor,
    },
    fromStockKeyId: line.toStockKeyId,
    toStockKeyId: line.fromStockKeyId,
    quantityField: `lines.${index}.quantity`,
    balanceFrom: !fromEnd.virtual,
    balanceTo: !toEnd.virtual,
    toLocationId: toEnd.locationId,
  };
}

async function applyReversalBalances(
  session: ReverseSession,
  branchId: string,
  prepared: readonly PreparedReversalMove[],
): Promise<void> {
  const common = {
    tenantId: session.stamp.tenantId,
    branchId,
    actorId: session.stamp.actorId,
    at: session.stamp.at,
  };
  const byKey = (left: { stockKeyId: string }, right: { stockKeyId: string }) =>
    left.stockKeyId.localeCompare(right.stockKeyId);
  const decreases = prepared
    .filter((move) => move.balanceFrom)
    .map((move) => ({ move, stockKeyId: move.fromStockKeyId }))
    .sort(byKey);
  const increases = prepared
    .filter((move) => move.balanceTo)
    .map((move) => ({ move, stockKeyId: move.toStockKeyId }))
    .sort(byKey);
  // Interleave by stock key id so two commands cannot deadlock (same order as moveBalances).
  const ordered = [...decreases.map((step) => ({ ...step, kind: 'out' as const })), ...increases.map((step) => ({ ...step, kind: 'in' as const }))];
  ordered.sort((left, right) => {
    const byStock = left.stockKeyId.localeCompare(right.stockKeyId);
    return byStock !== 0 ? byStock : left.kind.localeCompare(right.kind);
  });
  for (const step of ordered) {
    const qtyBase = step.move.base.baseQuantity.value;
    if (step.kind === 'in') {
      await increaseBalance(session.tx, { ...common, stockKeyId: step.stockKeyId, qtyBase });
      continue;
    }
    const taken = await decreaseBalanceUnreserved(session.tx, {
      ...common,
      stockKeyId: step.stockKeyId,
      qtyBase,
    });
    if (taken === null) {
      await refuseInsufficientStock(session.tx, step.move);
    }
  }
}

/**
 * Locks the units the mirror lines add to and refuses a unit whose tree holds stock at another
 * place, or a unit or tree that would be full. Only a physical to-key gains stock, so only its
 * unit is checked.
 */
async function refuseMirrorIntoUnits(
  session: ReverseSession,
  prepared: readonly PreparedReversalMove[],
  checked: { readonly lookups: PostingLookups; readonly ports: InventoryPorts },
): Promise<void> {
  const moves: MoveIntoPlacedKey[] = prepared.map((move) => ({
    index: move.index,
    fromStockKeyId: move.fromStockKeyId,
    toStockKeyId: move.toStockKeyId,
    toHandlingUnitId: move.balanceTo ? handlingUnitOfKey(checked.lookups, move.toStockKeyId) : null,
    toLocationId: move.toLocationId,
    baseQuantity: move.base.baseQuantity.value,
  }));
  const trees = await lockAndReadUnitContents(
    session.tx,
    moves.flatMap((move) => move.toHandlingUnitId ?? []),
  );
  refuseMovesIntoUnitsElsewhereOrFull(
    trees,
    moves,
    checked.ports.trackingDefinitions().handlingUnitTypes,
  );
}

/**
 * Posts a mirror movement that nets the original to zero; a to-key's unit must sit at its place,
 * and a to-key new to its unit must fit it.
 */
export async function postReversal(
  session: ReverseSession,
  context: ReverseContext,
): Promise<MovementResult> {
  const loaded = await findMovementWithLines(session.tx, session.input.movementId);
  if (!loaded || loaded.movement.branchId !== context.branchId) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  const type = assertReversible(loaded.movement);
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: loaded.lines.flatMap((line) => [line.fromStockKeyId, line.toStockKeyId]),
    itemIds: [],
    locationIds: [],
  });
  const prepared = loaded.lines.map((line) => {
    const baseUnit = lookups.unitCodes.get(line.baseUnitId);
    if (baseUnit === undefined) {
      throw new Error(`Base unit ${line.baseUnitId} has no unit code.`);
    }
    return prepareMirrorLine({ original: loaded.movement, type, line, baseUnit, lookups });
  });
  await refuseMirrorIntoUnits(session, prepared, { lookups, ports: context.ports });
  // Ledger first so a second reversal hits the unique index before balances move.
  let stored: { movementId: string; lineIds: string[] };
  try {
    stored = await storeMoveLedger(
      { tx: session.tx, stamp: session.stamp, actor: session.actor },
      {
        branchId: context.branchId,
        prepared,
        fields: {
          movementType: REVERSAL_KEY,
          commandId: session.input.commandId,
          businessDate: session.input.businessDate,
          reasonCode: session.input.reasonCode,
          note: null,
          dispositionId: null,
          sourceDocumentType: null,
          sourceDocumentId: null,
          sourceDocumentCode: null,
          reversalOf: loaded.movement.id,
        },
      },
    );
  } catch (error) {
    if (isUniqueViolationOn(error, REVERSAL_ONCE_INDEX)) {
      return refuseReversal(loaded.movement.id);
    }
    throw error;
  }
  await applyReversalBalances(session, context.branchId, prepared);
  return {
    commandId: session.input.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
  };
}
