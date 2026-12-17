import { handlingUnitErrors, inventoryCommandErrors, stockStatuses } from '@loomtiq/contracts';
import type { PlaceResult, SourceDocument } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import {
  checkMovementLine,
  coreMovementTypes,
  type MovementType,
} from '../domain/movement-type';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import type { MoveLineDraft } from './move-stock';
import {
  dimensionsWithLocation,
  finishMoveLines,
  moveBalances,
  storeMoveLedger,
} from './move-stock';
import type { InventoryPorts } from './ports';
import {
  LOCATION_INACTIVE,
  LOCATION_NOT_FOUND,
  loadPostingLookups,
  type PostingLookups,
} from './posting-lookups';

const SAME_LOCATION = 'The from and to locations must differ.';

export interface PlacementContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Shared body for put-away, transfer, issue to production and return from production. */
export interface PlacementCommand {
  readonly commandId: string;
  readonly businessDate: string;
  readonly note?: string;
  readonly sourceDocument?: SourceDocument | null;
  readonly lines: readonly {
    readonly stockKeyId: string;
    readonly quantity: { readonly value: string; readonly unit: string };
    readonly toLocationId: string;
  }[];
}

function movementTypeOf(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

function refusePlacementProblem(
  field: string,
  problem: { problem: string; value: string },
): never {
  if (problem.problem === 'route_not_allowed') {
    return refuseWith(inventoryCommandErrors.routeNotAllowed, field, problem.value);
  }
  return refuse(field, problem.problem, problem.value);
}

function loadActiveToPlace(options: {
  lookups: PostingLookups;
  branchId: string;
  fromLocationId: string;
  toLocationId: string;
  field: string;
}) {
  const { lookups, branchId, fromLocationId, toLocationId, field } = options;
  const toPlace = lookups.location(toLocationId);
  if (!toPlace || toPlace.branchId !== branchId) {
    return refuse(`${field}.toLocationId`, LOCATION_NOT_FOUND, toLocationId);
  }
  if (!toPlace.active) {
    return refuse(`${field}.toLocationId`, LOCATION_INACTIVE, toLocationId);
  }
  if (fromLocationId === toPlace.id) {
    return refuse(`${field}.toLocationId`, SAME_LOCATION, toLocationId);
  }
  return toPlace;
}

/** A placement never splits a handling unit (ADR-0028 D5); the whole unit moves instead. */
function refuseHandlingUnitStock(
  handlingUnitId: string | null,
  stockKeyId: string,
  field: string,
): void {
  if (handlingUnitId !== null) {
    refuseWith(handlingUnitErrors.moveRequired, `${field}.stockKeyId`, stockKeyId);
  }
}

function preparePlacement(options: {
  session: CommandSession<PlacementCommand>;
  context: PlacementContext;
  type: MovementType;
  placed: { line: PlacementCommand['lines'][number]; index: number; lookups: PostingLookups };
}): MoveLineDraft {
  const { session, context, type, placed } = options;
  const { line, index, lookups } = placed;
  const field = `lines.${index}`;
  const { input } = session;
  const {
    key,
    item,
    place: fromPlace,
  } = lookups.stockKeyWithPlace({
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  refuseHandlingUnitStock(key.handlingUnitId, line.stockKeyId, field);
  const toPlace = loadActiveToPlace({
    lookups,
    branchId: context.branchId,
    fromLocationId: key.locationId,
    toLocationId: line.toLocationId,
    field,
  });
  const fromStatus = z.enum(stockStatuses).parse(key.status);
  const [problem] = checkMovementLine(type, {
    from: {
      locationId: fromPlace.id,
      locationType: locationTypeSchema.parse(fromPlace.locationType),
      status: fromStatus,
    },
    to: {
      locationId: toPlace.id,
      locationType: locationTypeSchema.parse(toPlace.locationType),
      status: fromStatus,
    },
    reasonCode: null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
    const problemField =
      problem.problem === 'status_not_allowed' ? `${field}.stockKeyId` : `${field}.toLocationId`;
    return refusePlacementProblem(problemField, problem);
  }
  const base = baseQuantityOf(lookups.unitCodes, {
    quantity: line.quantity,
    item,
    field,
  });
  return {
    index,
    quantity: line.quantity,
    base,
    fromStockKeyId: key.id,
    toDimensions: dimensionsWithLocation(key, toPlace.id),
  };
}

/** Moves stock between physical places: keys, then balances, then the ledger, in one transaction. */
export async function postPlacement(
  session: CommandSession<PlacementCommand>,
  context: PlacementContext,
  movementTypeKey: string,
): Promise<PlaceResult> {
  const type = movementTypeOf(movementTypeKey);
  const { lines } = session.input;
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: lines.map((line) => line.stockKeyId),
    itemIds: [],
    locationIds: lines.map((line) => line.toLocationId),
  });
  const drafts = lines.map((line, index) =>
    preparePlacement({ session, context, type, placed: { line, index, lookups } }),
  );
  const prepared = await finishMoveLines(session, drafts);
  await moveBalances(session, context.branchId, prepared);
  const source = session.input.sourceDocument ?? null;
  const stored = await storeMoveLedger(session, {
    branchId: context.branchId,
    prepared,
    fields: {
      movementType: movementTypeKey,
      commandId: session.input.commandId,
      businessDate: session.input.businessDate,
      reasonCode: null,
      note: session.input.note ?? null,
      dispositionId: null,
      sourceDocumentType: source?.type ?? null,
      sourceDocumentId: source?.id ?? null,
      sourceDocumentCode: source?.code ?? null,
    },
  });
  return {
    commandId: session.input.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
    lines: stored.lines,
  };
}
