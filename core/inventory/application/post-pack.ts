import {
  handlingUnitErrors,
  inventoryCommandErrors,
  stockStatuses,
  trackingErrors,
  type PackCommand,
  type PackResult,
  type PlaceResult,
  type UnpackCommand,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandSession, WriteStamp } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import type { TrackingDefinitions } from '../domain/tracking-pack';
import { appendAttributeValues } from '../infra/attribute-value-repository';
import {
  findHandlingUnits,
  findOrCreateHandlingUnits,
  type StoredHandlingUnit,
} from '../infra/handling-unit-repository';
import {
  findTrackingDimensionsForItems,
  type TrackingDimensions,
} from '../infra/tracking-policy-repository';
import { refuseMovementLineProblem } from './create-stock';
import {
  handlingUnitOfKey,
  lockAndReadUnitContents,
  refuseMovesIntoFullUnits,
  refuseUnitsAtAnotherPlace,
} from './handling-unit-contents';
import {
  refuseBadUnitAttributes,
  refuseUnitParentAndType,
  type LineUnit,
} from './inbound-handling-units';
import { attributeRow, definitionOf, policyOf } from './inbound-lots';
import {
  baseQuantityOf,
  refuse,
  quantitiesTakenFrom,
  refuseTooManyDecimals,
  refuseWith,
} from './line-support';
import {
  dimensionsWithLocation,
  finishMoveLines,
  moveBalances,
  storeMoveLedger,
  type MoveLineDraft,
  type PreparedMove,
} from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

const PACK_KEY = 'pack';
const UNPACK_KEY = 'unpack';
const TARGET_FIELD = 'handlingUnit';
const HANDLING_UNIT_NOT_FOUND = 'The handling unit was not found.';
const CODE_EXISTS = 'A handling unit with this code exists; pack into it as an existing unit.';
const ALREADY_IN_UNIT = 'This stock is already in the handling unit.';
const NOT_IN_UNIT = 'This stock is not in a handling unit.';

export interface PackContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

type NewPackTarget = Extract<PackCommand['handlingUnit'], { kind: 'new' }>;
type StockLine = PackCommand['lines'][number];
type FoundKey = ReturnType<PostingLookups['stockKeyWithPlace']>;

/** The unit a pack fills, and its stored row when this pack made it. */
interface PackTarget {
  readonly unit: NonNullable<LineUnit>;
  readonly made: StoredHandlingUnit | null;
}

export interface PostedPack {
  readonly result: PackResult;
  readonly unitMade: StoredHandlingUnit | null;
}

interface TargetSession {
  readonly tx: AppDatabase;
  readonly stamp: WriteStamp;
  readonly branchId: string;
}

function movementTypeNamed(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

/** A unit of another branch is refused here, before any lock. */
async function existingTarget(session: TargetSession, handlingUnitId: string): Promise<PackTarget> {
  const field = `${TARGET_FIELD}.handlingUnitId`;
  const unit = (await findHandlingUnits(session.tx, [handlingUnitId])).get(handlingUnitId);
  if (unit === undefined) {
    return refuse(field, HANDLING_UNIT_NOT_FOUND, handlingUnitId);
  }
  if (unit.branchId !== session.branchId) {
    refuseWith(handlingUnitErrors.notHere, field, handlingUnitId);
  }
  return { unit: { id: unit.id, code: unit.code, typeKey: unit.typeKey }, made: null };
}

function refuseNewTargetShape(target: NewPackTarget, definitions: TrackingDefinitions): void {
  if (target.parent !== null) {
    refuseWith(
      inventoryCommandErrors.notSupportedYet,
      `${TARGET_FIELD}.parent`,
      target.parent.code,
    );
  }
  refuseUnitParentAndType(TARGET_FIELD, target, definitions.handlingUnitTypes);
  refuseBadUnitAttributes(TARGET_FIELD, target, definitions);
  const sent = new Set(target.attributes.map((attribute) => attribute.code));
  const type = definitions.handlingUnitTypes.find((candidate) => candidate.key === target.typeKey);
  const missing = type?.requiredAttributes.find((code) => !sent.has(code));
  if (missing !== undefined) {
    refuseWith(trackingErrors.attributeRequired, `${TARGET_FIELD}.attributes`, missing);
  }
}

/** Makes the unit in the posting branch with no parent; a code already stored is refused. */
async function newTarget(
  session: TargetSession,
  target: NewPackTarget,
  definitions: TrackingDefinitions,
): Promise<PackTarget> {
  refuseNewTargetShape(target, definitions);
  const stored = await findOrCreateHandlingUnits(session.tx, session.stamp, [
    { branchId: session.branchId, code: target.code, typeKey: target.typeKey, parentCode: null },
  ]);
  const unit = stored.get(target.code);
  if (unit === undefined) {
    throw new Error(`Handling unit ${target.code} was not returned.`);
  }
  if (!unit.made) {
    refuse(`${TARGET_FIELD}.code`, CODE_EXISTS, target.code);
  }
  await appendAttributeValues(
    session.tx,
    session.stamp,
    target.attributes.map((attribute, index) =>
      attributeRow({
        owner: { lotId: null, handlingUnitId: unit.id },
        definition: definitionOf(definitions.attributes, attribute.code),
        attribute,
        field: `${TARGET_FIELD}.attributes.${index}`,
        reasonCode: null,
      }),
    ),
  );
  return { unit: { id: unit.id, code: unit.code, typeKey: unit.typeKey }, made: unit };
}

/** The line checked against the type at its own place and status, moving into `handlingUnitId`. */
function keptPlaceDraft(
  type: MovementType,
  placed: { line: StockLine; index: number; lookups: PostingLookups; found: FoundKey },
  handlingUnitId: string | null,
): MoveLineDraft {
  const { line, index, lookups, found } = placed;
  const { key, item, place } = found;
  const end = {
    locationId: place.id,
    locationType: locationTypeSchema.parse(place.locationType),
    status: z.enum(stockStatuses).parse(key.status),
  };
  const [problem] = checkMovementLine(type, {
    from: end,
    to: end,
    reasonCode: null,
    sourceDocumentType: null,
  });
  if (problem) {
    refuseMovementLineProblem(`lines.${index}.stockKeyId`, problem);
  }
  return {
    index,
    quantity: line.quantity,
    base: baseQuantityOf(lookups.unitCodes, {
      quantity: line.quantity,
      item,
      field: `lines.${index}`,
    }),
    fromStockKeyId: key.id,
    toDimensions: { ...dimensionsWithLocation(key, key.locationId), handlingUnitId },
  };
}

function packDraft(
  packing: {
    lookups: PostingLookups;
    policies: ReadonlyMap<string, TrackingDimensions>;
    branchId: string;
    unitId: string;
  },
  line: StockLine,
  index: number,
): MoveLineDraft {
  const { lookups, policies, branchId, unitId } = packing;
  const field = `lines.${index}`;
  const found = lookups.stockKeyWithPlace({ branchId, stockKeyId: line.stockKeyId, field });
  if (!policyOf(policies, found.key.itemId).handlingUnitTracked) {
    refuseWith(trackingErrors.handlingUnitNotTracked, `${field}.stockKeyId`, found.key.itemId);
  }
  if (found.key.handlingUnitId === unitId) {
    refuse(`${field}.stockKeyId`, ALREADY_IN_UNIT, line.stockKeyId);
  }
  return keptPlaceDraft(movementTypeNamed(PACK_KEY), { line, index, lookups, found }, unitId);
}

function unitsOfFromKeys(lookups: PostingLookups, drafts: readonly MoveLineDraft[]): string[] {
  return drafts.flatMap((draft) => handlingUnitOfKey(lookups, draft.fromStockKeyId) ?? []);
}

async function storeKeptPlaceLedger(
  session: CommandSession<PackCommand | UnpackCommand>,
  posted: { branchId: string; prepared: readonly PreparedMove[]; movementType: string },
): Promise<PlaceResult> {
  const { input } = session;
  const stored = await storeMoveLedger(session, {
    branchId: posted.branchId,
    prepared: posted.prepared,
    fields: {
      movementType: posted.movementType,
      commandId: input.commandId,
      businessDate: input.businessDate,
      reasonCode: null,
      note: input.note ?? null,
      dispositionId: null,
      sourceDocumentType: null,
      sourceDocumentId: null,
      sourceDocumentCode: null,
    },
  });
  return {
    commandId: input.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
    lines: stored.lines,
  };
}

async function loadCheckedLookups(
  session: CommandSession<PackCommand | UnpackCommand>,
  context: Pick<PackContext, 'ports' | 'branchId'>,
) {
  const { lines } = session.input;
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: lines.map((line) => line.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  await refuseTooManyDecimals(
    session,
    { ...context, unitCodes: lookups.unitCodes },
    quantitiesTakenFrom(lines, lookups),
  );
  return lookups;
}

/**
 * Puts stock at a place into a new or existing unit, keeping place and status (ADR-0028 D7):
 * the target, the lines, one lock over the target and the repacked units, the place check,
 * keys, the room check, balances, then the ledger.
 */
export async function postPack(
  session: CommandSession<PackCommand>,
  context: PackContext,
): Promise<PostedPack> {
  const { input, tx } = session;
  const definitions = context.ports.trackingDefinitions();
  const targetSession = { tx, stamp: session.stamp, branchId: context.branchId };
  const target =
    input.handlingUnit.kind === 'existing'
      ? await existingTarget(targetSession, input.handlingUnit.handlingUnitId)
      : await newTarget(targetSession, input.handlingUnit, definitions);
  const lookups = await loadCheckedLookups(session, context);
  const policies = await findTrackingDimensionsForItems(
    tx,
    input.lines.flatMap((line) => lookups.stockKey(line.stockKeyId)?.itemId ?? []),
  );
  const packing = { lookups, policies, branchId: context.branchId, unitId: target.unit.id };
  const drafts = input.lines.map((line, index) => packDraft(packing, line, index));
  const trees = await lockAndReadUnitContents(tx, [
    ...new Set([target.unit.id, ...unitsOfFromKeys(lookups, drafts)]),
  ]);
  refuseUnitsAtAnotherPlace(drafts, {
    units: drafts.map(() => target.unit),
    trees,
    refusedField: (index) => `lines.${index}.stockKeyId`,
  });
  const prepared = await finishMoveLines(session, drafts);
  refuseMovesIntoFullUnits(
    trees,
    prepared.map((move) => ({
      index: move.index,
      fromStockKeyId: move.fromStockKeyId,
      toStockKeyId: move.toStockKeyId,
      toHandlingUnitId: target.unit.id,
      baseQuantity: move.base.baseQuantity.value,
    })),
    definitions.handlingUnitTypes,
  );
  await moveBalances(session, context.branchId, prepared);
  const placed = await storeKeptPlaceLedger(session, {
    branchId: context.branchId,
    prepared,
    movementType: PACK_KEY,
  });
  return { result: { ...placed, handlingUnitId: target.unit.id }, unitMade: target.made };
}

/**
 * Takes stock, whole or part of a key, out of its unit onto a key with no unit at the same place
 * and status. Any item may be unpacked (decision Q2), and there is no room or place check.
 */
export async function postUnpack(
  session: CommandSession<UnpackCommand>,
  context: PackContext,
): Promise<PlaceResult> {
  const lookups = await loadCheckedLookups(session, context);
  const unpack = movementTypeNamed(UNPACK_KEY);
  const drafts = session.input.lines.map((line, index) => {
    const field = `lines.${index}`;
    const found = lookups.stockKeyWithPlace({
      branchId: context.branchId,
      stockKeyId: line.stockKeyId,
      field,
    });
    if (found.key.handlingUnitId === null) {
      refuse(`${field}.stockKeyId`, NOT_IN_UNIT, line.stockKeyId);
    }
    return keptPlaceDraft(unpack, { line, index, lookups, found }, null);
  });
  // Locked before balances, so an unpack waits for a move of the same unit.
  await lockAndReadUnitContents(session.tx, [...new Set(unitsOfFromKeys(lookups, drafts))]);
  const prepared = await finishMoveLines(session, drafts);
  await moveBalances(session, context.branchId, prepared);
  return storeKeptPlaceLedger(session, {
    branchId: context.branchId,
    prepared,
    movementType: UNPACK_KEY,
  });
}
