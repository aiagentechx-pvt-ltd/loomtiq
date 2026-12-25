import {
  inventoryCommandErrors,
  stockStatuses,
  type MovementResult,
  type ReverseCommand,
  type SourceDocument,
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
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { MATERIAL_REQUEST_DOCUMENT_TYPE } from '../domain/reserved-document-type';
import {
  findMovementWithLines,
  type MovementLineRecord,
  type MovementRecord,
} from '../infra/ledger-repository';
import { changeBalancesTogether, lockBalancesFirst, type BalanceStep } from './balance-changes';
import { refuseMovementLineProblem } from './create-stock';
import {
  handlingUnitOfKey,
  lockAndReadUnitContents,
  refuseMovesIntoUnitsElsewhereOrFull,
  type MoveIntoPlacedKey,
} from './handling-unit-contents';
import { refuseWith } from './line-support';
import { addingStep, storeMoveLedger, takingStep, type PreparedMove } from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { refuseExpiredStock } from './refuse-expired-stock';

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
  /** Given by the module that owns the movement's source document; without it such a movement is refused. */
  readonly ownedDocument?: SourceDocument;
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

function documentTextOf({ type, id, code }: SourceDocument): string {
  return `${type} ${code}, ${id === null ? 'no id' : `id ${id}`}`;
}

/** The movement names exactly the document the caller owns, or names none and the caller claims none. */
function assertDocumentIsOwned(original: MovementRecord, owned: SourceDocument | undefined): void {
  if (owned === undefined) {
    if (original.sourceDocumentType !== null) {
      refuseReversal(original.id);
    }
    return;
  }
  if (
    original.sourceDocumentType !== owned.type ||
    original.sourceDocumentId !== owned.id ||
    original.sourceDocumentCode !== owned.code
  ) {
    refuseWith(inventoryCommandErrors.reversalNotAllowed, 'sourceDocument', documentTextOf(owned));
  }
}

function assertReversible(
  original: MovementRecord,
  owned: SourceDocument | undefined,
): MovementType {
  if (original.reversalOf !== null || original.movementType === REVERSAL_KEY) {
    return refuseReversal(original.id);
  }
  if (original.dispositionId !== null) {
    return refuseReversal(original.id);
  }
  assertDocumentIsOwned(original, owned);
  // Reversing it would bring the stock back and leave the request issued. Leftovers come back with
  // a return.
  if (original.sourceDocumentType === MATERIAL_REQUEST_DOCUMENT_TYPE) {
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
): LineEnd & { virtual: boolean; lotId: string | null } {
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
    lotId: key.lotId,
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

/**
 * Refuses expired stock that the reversal would move onto a production place from another place.
 * Stock that was used up or scrapped there comes back from no real place, and stays open: nothing
 * else can correct a wrong production report or scrap (ADR-0038 D6).
 */
async function refuseExpiredBackIntoProduction(
  session: ReverseSession,
  context: ReverseContext,
  reversal: {
    readonly movementId: string;
    readonly lines: readonly MovementLineRecord[];
    readonly lookups: PostingLookups;
  },
): Promise<void> {
  const { movementId, lines, lookups } = reversal;
  const used = lines.flatMap((line) => {
    const from = loadKeyEnd(lookups, line.toStockKeyId, movementId);
    const to = loadKeyEnd(lookups, line.fromStockKeyId, movementId);
    const staysInPlace = to.locationId === from.locationId;
    if (to.locationType !== 'production' || from.virtual || staysInPlace) {
      return [];
    }
    return [{ field: 'movementId', lotId: to.lotId }];
  });
  await refuseExpiredStock(session, context, used);
}

/** Adds before it takes on one key, so a line can take what another line of the mirror brings back. */
function reversalStepsOf(prepared: readonly PreparedReversalMove[]): BalanceStep[] {
  return [
    ...prepared.filter((move) => move.balanceTo).map(addingStep),
    ...prepared.filter((move) => move.balanceFrom).map(takingStep),
  ];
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

/** Writes the mirror movement; a movement that already has a reversal is refused. */
async function storeReversalLedger(
  session: ReverseSession,
  context: ReverseContext,
  reversal: {
    readonly original: MovementRecord;
    readonly prepared: readonly PreparedReversalMove[];
  },
): Promise<{ movementId: string; lineIds: string[] }> {
  const { original, prepared } = reversal;
  try {
    return await storeMoveLedger(
      { tx: session.tx, stamp: session.stamp, actor: session.actor },
      {
        branchId: context.branchId,
        prepared,
        fields: {
          movementType: REVERSAL_KEY,
          commandId: session.input.commandId,
          businessDate: session.input.businessDate,
          reasonCode: session.input.reasonCode,
          note: session.input.note ?? null,
          dispositionId: null,
          sourceDocumentType: original.sourceDocumentType,
          sourceDocumentId: original.sourceDocumentId,
          sourceDocumentCode: original.sourceDocumentCode,
          reversalOf: original.id,
        },
      },
    );
  } catch (error) {
    if (isUniqueViolationOn(error, REVERSAL_ONCE_INDEX)) {
      return refuseReversal(original.id);
    }
    throw error;
  }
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
  const type = assertReversible(loaded.movement, context.ownedDocument);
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
  await refuseExpiredBackIntoProduction(session, context, {
    movementId: loaded.movement.id,
    lines: loaded.lines,
    lookups,
  });
  await refuseMirrorIntoUnits(session, prepared, { lookups, ports: context.ports });
  // Lock the balances first: otherwise a count could open between the ledger's freeze check and the
  // balance change (ADR-0029 D5). Write the ledger before the balances: a second reversal then meets
  // the unique index, not missing stock.
  const steps = reversalStepsOf(prepared);
  await lockBalancesFirst(
    session,
    context.branchId,
    steps.map((step) => step.stockKeyId),
  );
  const stored = await storeReversalLedger(session, context, {
    original: loaded.movement,
    prepared,
  });
  await changeBalancesTogether(session, context.branchId, steps);
  return {
    commandId: session.input.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
  };
}
