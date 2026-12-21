import { handlingUnitErrors, inventoryCommandLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import type { WriteStamp } from '@loomtiq/write';
import type { HandlingUnitType } from '../domain/tracking-pack';
import {
  findHandlingUnits,
  lockHandlingUnits,
  readHandlingUnitContents,
  readNestedUnits,
  readUnitsAndParents,
  type HandlingUnitContentKey,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import {
  finishInboundLines,
  type InboundLineDraft,
  type PreparedInboundLine,
} from './create-stock';
import { lineUnitOf, type LineUnit } from './inbound-handling-units';
import { refuse, refuseWith } from './line-support';
import type { PostingLookups } from './posting-lookups';

/** A line's target place, before or after its key is interned. */
interface InboundTarget {
  readonly toDimensions: { readonly locationId: string };
}

/** Every unit in the trees a posting adds to, the outermost unit of each, and their content keys. */
export interface UnitTrees {
  readonly units: ReadonlyMap<string, HandlingUnitNode>;
  readonly outermostOf: ReadonlyMap<string, HandlingUnitNode>;
  readonly contents: readonly HandlingUnitContentKey[];
}

/** A stock key a line adds to a unit, and the field a refusal names. */
interface UnitAddition {
  readonly field: string;
  readonly handlingUnitId: string;
  readonly stockKeyId: string;
}

/** A line that takes base quantity from one key and adds it to another, maybe in a unit. */
export interface MoveIntoUnit {
  readonly index: number;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly toHandlingUnitId: string | null;
  readonly baseQuantity: string;
  /** The field a refusal names; `lines.<index>.stockKeyId` when the posting says none. */
  readonly refusedField?: string;
}

/**
 * Locks the units' trees and reads their content keys before any balance, checks their place,
 * interns every key, then refuses a unit or tree that would be full.
 * Use it in place of `finishInboundLines` on a posting whose lines may name a unit.
 */
export async function finishInboundUnitLines(
  session: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
  drafts: readonly InboundLineDraft[],
  {
    units,
    handlingUnitTypes,
  }: {
    readonly units: readonly LineUnit[];
    readonly handlingUnitTypes: readonly HandlingUnitType[];
  },
): Promise<PreparedInboundLine[]> {
  const unitIds = units.flatMap((unit) => (unit === null ? [] : [unit.id]));
  const trees = await lockAndReadUnitContents(session.tx, unitIds);
  refuseUnitsAtAnotherPlace(drafts, {
    units,
    trees,
    refusedField: (index) => `lines.${index}.handlingUnit.code`,
  });
  const prepared = await finishInboundLines(session, drafts);
  const additions = prepared.flatMap(({ toStockKeyId }, index) => {
    const unit = lineUnitOf(units, index);
    return unit === null
      ? []
      : [
          {
            field: `lines.${index}.handlingUnit`,
            handlingUnitId: unit.id,
            stockKeyId: toStockKeyId,
          },
        ];
  });
  refuseFullUnits(trees, additions, { handlingUnitTypes, emptiedKeyIds: new Set() });
  return prepared;
}

/**
 * Walks up to each outermost unit and locks those, then walks down and locks the units nested
 * in them, each group in id order: a unit another posting nested meanwhile is seen once the lock
 * is held. Then reads the trees' content keys once. Every posting that adds to a unit uses this.
 */
export async function lockAndReadUnitContents(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<UnitTrees> {
  const upward = await readUnitsAndParents(tx, handlingUnitIds);
  const outermostIds = [...upward.values()]
    .filter((unit) => unit.parentHandlingUnitId === null)
    .map((unit) => unit.id);
  await lockHandlingUnits(tx, outermostIds);
  const nested = await readNestedUnits(tx, outermostIds);
  await lockHandlingUnits(tx, [...nested.keys()]);
  const units = new Map([...upward, ...nested]);
  return {
    units,
    outermostOf: outermostByUnit(units),
    contents: await readHandlingUnitContents(tx, [...units.keys()]),
  };
}

/** A unit a command names, the field a refusal names, and the message when it is unknown. */
export interface NamedUnit {
  readonly handlingUnitId: string;
  readonly field: string;
  readonly notFoundMessage: string;
}

/**
 * Before any lock: every named unit must exist and belong to the posting branch. An unknown unit
 * gets a plain refusal; one of another branch gets `handling_unit_not_here` (one branch per unit).
 */
export async function refuseUnitsUnknownOrElsewhere(
  tx: AppDatabase,
  named: readonly NamedUnit[],
  branchId: string,
): Promise<void> {
  const found = await findHandlingUnits(
    tx,
    named.map((unit) => unit.handlingUnitId),
  );
  for (const { handlingUnitId, field, notFoundMessage } of named) {
    const unit = found.get(handlingUnitId);
    if (unit === undefined) {
      return refuse(field, notFoundMessage, handlingUnitId);
    }
    if (unit.branchId !== branchId) {
      refuseWith(handlingUnitErrors.notHere, field, handlingUnitId);
    }
  }
}

/**
 * The trees were walked up before their outermost units were locked, so a nest committed in
 * between leaves a stale parent: every unit read must still have the parent it was read with.
 * The refusal names the command's field and message.
 */
export async function refuseChangedTrees(
  tx: AppDatabase,
  trees: UnitTrees,
  refusal: { readonly field: string; readonly message: string },
): Promise<void> {
  const current = await findHandlingUnits(tx, [...trees.units.keys()]);
  for (const unit of trees.units.values()) {
    if (current.get(unit.id)?.parentHandlingUnitId !== unit.parentHandlingUnitId) {
      refuse(refusal.field, refusal.message, unit.code);
    }
  }
}

/** The handling unit a stored key names, or null. */
export function handlingUnitOfKey(lookups: PostingLookups, stockKeyId: string): string | null {
  return lookups.stockKey(stockKeyId)?.handlingUnitId ?? null;
}

/**
 * After the units are locked, before the ledger: a to-key new to its unit must fit the unit and
 * its tree. A from-key this posting takes whole no longer counts.
 */
export function refuseMovesIntoFullUnits(
  trees: UnitTrees,
  moves: readonly MoveIntoUnit[],
  handlingUnitTypes: readonly HandlingUnitType[],
): void {
  const additions = moves.flatMap((move) =>
    move.toHandlingUnitId === null
      ? []
      : [
          {
            field: move.refusedField ?? `lines.${move.index}.stockKeyId`,
            handlingUnitId: move.toHandlingUnitId,
            stockKeyId: move.toStockKeyId,
          },
        ],
  );
  refuseFullUnits(trees, additions, {
    handlingUnitTypes,
    emptiedKeyIds: keysEmptiedBy(trees.contents, moves),
  });
}

/** A move into a stored key, with the place that key sits at. */
export interface MoveIntoPlacedKey extends MoveIntoUnit {
  readonly toLocationId: string;
}

/**
 * After the units are locked, for a posting that adds to stored keys (adjustment, count,
 * reversal): a to-unit whose tree holds stock at another place is refused first (ADR-0028 D5),
 * then a to-key new to a full unit (D6), both at `lines.<n>.stockKeyId` unless the move names
 * its own field. Moves are in line order.
 */
export function refuseMovesIntoUnitsElsewhereOrFull(
  trees: UnitTrees,
  moves: readonly MoveIntoPlacedKey[],
  handlingUnitTypes: readonly HandlingUnitType[],
): void {
  // Stock this posting takes away does not hold a tree in place: a reversal of a whole-unit move,
  // or an adjustment or count that empties the old place in the same posting, may refill another.
  const emptied = keysEmptiedBy(trees.contents, moves);
  refuseUnitsAtAnotherPlace(
    moves.map((move) => ({ toDimensions: { locationId: move.toLocationId } })),
    {
      units: moves.map((move) =>
        move.toHandlingUnitId === null ? null : unitOf(trees, move.toHandlingUnitId),
      ),
      trees: { ...trees, contents: trees.contents.filter((key) => !emptied.has(key.stockKeyId)) },
      refusedField: (index) => moves[index]?.refusedField ?? `lines.${index}.stockKeyId`,
    },
  );
  refuseMovesIntoFullUnits(trees, moves, handlingUnitTypes);
}

function keysEmptiedBy(
  contents: readonly HandlingUnitContentKey[],
  moves: readonly MoveIntoUnit[],
): Set<string> {
  const taken = new Map<string, string>();
  for (const { fromStockKeyId, baseQuantity } of moves) {
    taken.set(fromStockKeyId, addDecimal(taken.get(fromStockKeyId) ?? '0', baseQuantity));
  }
  const emptied = contents.filter((key) => {
    const takenBase = taken.get(key.stockKeyId);
    return takenBase !== undefined && compareDecimal(takenBase, key.onHand) >= 0;
  });
  return new Set(emptied.map((key) => key.stockKeyId));
}

function outermostByUnit(
  units: ReadonlyMap<string, HandlingUnitNode>,
): Map<string, HandlingUnitNode> {
  const outermost = new Map<string, HandlingUnitNode>();
  for (const unit of units.values()) {
    let top = unit;
    for (let step = 0; step < units.size && top.parentHandlingUnitId !== null; step += 1) {
      top = units.get(top.parentHandlingUnitId) ?? top;
    }
    outermost.set(unit.id, top);
  }
  return outermost;
}

function outermostOfUnit(trees: UnitTrees, handlingUnitId: string): HandlingUnitNode {
  const outermost = trees.outermostOf.get(handlingUnitId);
  if (outermost === undefined) {
    throw new Error(`Handling unit ${handlingUnitId} was not read with its tree.`);
  }
  return outermost;
}

/**
 * A tree holding stock at another place, or two lines putting it in two places, is refused at
 * the field the caller names for the line; an empty tree has no place. The contents were read
 * under row-level security, and they hold all of a tree's stock because a unit or parent of
 * another branch was already refused.
 */
export function refuseUnitsAtAnotherPlace(
  drafts: readonly InboundTarget[],
  lineUnits: {
    readonly units: readonly LineUnit[];
    readonly trees: UnitTrees;
    readonly refusedField: (index: number) => string;
  },
): void {
  const { units, trees, refusedField } = lineUnits;
  const placeOfTree = new Map<string, string>();
  for (const key of trees.contents) {
    placeOfTree.set(outermostOfUnit(trees, key.handlingUnitId).id, key.locationId);
  }
  for (const [index, { toDimensions }] of drafts.entries()) {
    const unit = lineUnitOf(units, index);
    if (unit === null) {
      continue;
    }
    const treeId = outermostOfUnit(trees, unit.id).id;
    const place = placeOfTree.get(treeId) ?? toDimensions.locationId;
    if (place !== toDimensions.locationId) {
      refuseWith(handlingUnitErrors.notHere, refusedField(index), unit.code);
    }
    placeOfTree.set(treeId, place);
  }
}

const NEST_PARENT_FIELD = 'parentHandlingUnitId';

/** A unit and the parent it is about to go into. */
export interface UnitNest {
  readonly handlingUnitId: string;
  readonly parentHandlingUnitId: string;
}

/** True when the unit is the ancestor or sits somewhere inside it in the trees read. */
export function sitsInside(
  units: ReadonlyMap<string, HandlingUnitNode>,
  handlingUnitId: string,
  ancestorId: string,
): boolean {
  let currentId: string | null = handlingUnitId;
  for (let step = 0; currentId !== null && step <= units.size; step += 1) {
    if (currentId === ancestorId) {
      return true;
    }
    currentId = units.get(currentId)?.parentHandlingUnitId ?? null;
  }
  return false;
}

/** The keys the parent's tree holds once the unit is in it: its whole tree plus the unit's subtree. */
function keysAfterNest(trees: UnitTrees, nest: UnitNest): HandlingUnitContentKey[] {
  const treeId = outermostOfUnit(trees, nest.parentHandlingUnitId).id;
  return trees.contents.filter(
    (key) =>
      outermostOfUnit(trees, key.handlingUnitId).id === treeId ||
      sitsInside(trees.units, key.handlingUnitId, nest.handlingUnitId),
  );
}

/**
 * A unit and its parent's tree that both hold stock must hold it at one place (ADR-0028 D5);
 * an empty tree has none. Refused at `parentHandlingUnitId`.
 */
export function refuseNestAtAnotherPlace(trees: UnitTrees, nest: UnitNest): void {
  const places = new Set(keysAfterNest(trees, nest).map((key) => key.locationId));
  if (places.size > 1) {
    refuseWith(
      handlingUnitErrors.notHere,
      NEST_PARENT_FIELD,
      unitOf(trees, nest.handlingUnitId).code,
    );
  }
}

/**
 * The parent's whole tree plus the unit's subtree may not hold more distinct non-zero keys than
 * `linesMax` (ADR-0028 D6); the refusal names the outermost unit. `maxContentKeys` counts only
 * keys directly in a unit, so a nest never changes it.
 */
export function refuseNestIntoFullTree(trees: UnitTrees, nest: UnitNest): void {
  const outermost = outermostOfUnit(trees, nest.parentHandlingUnitId);
  const count = keysAfterNest(trees, nest).length;
  refuseOverLimit(
    NEST_PARENT_FIELD,
    { code: outermost.code, count },
    inventoryCommandLimits.linesMax,
  );
}

/**
 * Distinct non-zero keys directly in a unit may not pass its type's `maxContentKeys`, and those
 * in its whole tree may not pass `linesMax`. A key already in the unit adds nothing.
 */
function refuseFullUnits(
  trees: UnitTrees,
  additions: readonly UnitAddition[],
  limits: {
    readonly handlingUnitTypes: readonly HandlingUnitType[];
    readonly emptiedKeyIds: ReadonlySet<string>;
  },
): void {
  const keysOfUnit = new Map<string, Set<string>>();
  const keysOfTree = new Map<string, Set<string>>();
  for (const key of trees.contents) {
    if (!limits.emptiedKeyIds.has(key.stockKeyId)) {
      keysIn(keysOfUnit, key.handlingUnitId).add(key.stockKeyId);
      keysIn(keysOfTree, outermostOfUnit(trees, key.handlingUnitId).id).add(key.stockKeyId);
    }
  }
  for (const { field, handlingUnitId, stockKeyId } of additions) {
    const unitKeys = keysIn(keysOfUnit, handlingUnitId);
    if (unitKeys.has(stockKeyId)) {
      continue;
    }
    const unit = unitOf(trees, handlingUnitId);
    const outermost = outermostOfUnit(trees, handlingUnitId);
    const unitLimit = contentKeyLimit(limits.handlingUnitTypes, unit.typeKey);
    refuseOverLimit(field, { code: unit.code, count: unitKeys.add(stockKeyId).size }, unitLimit);
    const treeCount = keysIn(keysOfTree, outermost.id).add(stockKeyId).size;
    refuseOverLimit(
      field,
      { code: outermost.code, count: treeCount },
      inventoryCommandLimits.linesMax,
    );
  }
}

function keysIn(keysByUnit: Map<string, Set<string>>, handlingUnitId: string): Set<string> {
  const keys = keysByUnit.get(handlingUnitId) ?? new Set<string>();
  keysByUnit.set(handlingUnitId, keys);
  return keys;
}

function unitOf(trees: UnitTrees, handlingUnitId: string): HandlingUnitNode {
  const unit = trees.units.get(handlingUnitId);
  if (unit === undefined) {
    throw new Error(`Handling unit ${handlingUnitId} was not read with its tree.`);
  }
  return unit;
}

function refuseOverLimit(
  field: string,
  held: { readonly code: string; readonly count: number },
  limit: number,
): void {
  if (held.count > limit) {
    refuseWith(handlingUnitErrors.full, field, `${held.code}: ${held.count} > ${limit}`);
  }
}

function contentKeyLimit(types: readonly HandlingUnitType[], typeKey: string): number {
  const type = types.find((candidate) => candidate.key === typeKey);
  if (type === undefined) {
    throw new Error(`Handling unit type ${typeKey} passed checks but is not in the pack types.`);
  }
  return type.maxContentKeys;
}
