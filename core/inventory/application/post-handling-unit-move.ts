import {
  handlingUnitErrors,
  inventoryCommandLimits,
  type MoveHandlingUnitsCommand,
  type MoveHandlingUnitsResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandSession } from '@loomtiq/write';
import type { MovementType } from '../domain/movement-type';
import {
  findHandlingUnits,
  setHandlingUnitParent,
  type HandlingUnitContentKey,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import { lockAndReadUnitContents, type UnitTrees } from './handling-unit-contents';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import {
  dimensionsWithLocation,
  finishMoveLines,
  moveBalances,
  storeMoveLedger,
  type MoveLineDraft,
  type PreparedMove,
} from './move-stock';
import {
  loadActiveToPlace,
  movementTypeOf,
  placementProblem,
  refusePlacementProblem,
  type PlacementContext,
} from './post-placement';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

const UNIT_NOT_FOUND = 'The handling unit was not found.';
const UNITS_CHANGED = 'The handling units changed while this move waited. Try again.';
const MOVES_WITH_ANCESTOR = 'It already moves with the unit it sits in.';
const EMPTY_UNIT = 'An empty unit has no place.';

type UnitLine = MoveHandlingUnitsCommand['lines'][number];

/** A unit this move took out of its parent, for the audit. */
export interface UnitTakenOut {
  readonly handlingUnitId: string;
  readonly parentHandlingUnitId: string;
}

export interface PostedUnitMove {
  readonly result: MoveHandlingUnitsResult;
  readonly unitsTakenOut: readonly UnitTakenOut[];
}

/** A content key that moves, and the command line whose unit carries it. */
interface MovingKey {
  readonly content: HandlingUnitContentKey;
  readonly lineIndex: number;
  readonly toLocationId: string;
}

interface MoveChecks {
  readonly type: MovementType;
  readonly lookups: PostingLookups;
  readonly branchId: string;
  readonly sourceDocumentType: string | null;
}

/** An unknown unit, or one of another branch, is refused before any lock. */
async function refuseUnknownOrElsewhere(
  tx: AppDatabase,
  lines: readonly UnitLine[],
  branchId: string,
): Promise<void> {
  const found = await findHandlingUnits(
    tx,
    lines.map((line) => line.handlingUnitId),
  );
  for (const [index, { handlingUnitId }] of lines.entries()) {
    const unit = found.get(handlingUnitId);
    if (unit === undefined) {
      return refuse(`lines.${index}.handlingUnitId`, UNIT_NOT_FOUND, handlingUnitId);
    }
    if (unit.branchId !== branchId) {
      refuseWith(handlingUnitErrors.notHere, `lines.${index}.handlingUnitId`, handlingUnitId);
    }
  }
}

/**
 * The trees were walked up before their outermost units were locked, so a nest committed in
 * between leaves a stale parent: every unit read must still have the parent it was read with.
 */
async function refuseChangedTrees(tx: AppDatabase, trees: UnitTrees): Promise<void> {
  const current = await findHandlingUnits(tx, [...trees.units.keys()]);
  for (const unit of trees.units.values()) {
    if (current.get(unit.id)?.parentHandlingUnitId !== unit.parentHandlingUnitId) {
      refuse('lines', UNITS_CHANGED, unit.code);
    }
  }
}

function ancestorsOf(units: ReadonlyMap<string, HandlingUnitNode>, unitId: string): string[] {
  const ancestors: string[] = [];
  let parentId = units.get(unitId)?.parentHandlingUnitId ?? null;
  while (parentId !== null && ancestors.length < units.size) {
    ancestors.push(parentId);
    parentId = units.get(parentId)?.parentHandlingUnitId ?? null;
  }
  return ancestors;
}

function subtreeOf(units: ReadonlyMap<string, HandlingUnitNode>, unitId: string): Set<string> {
  const subtree = new Set([unitId]);
  let level = [unitId];
  while (level.length > 0) {
    const parents = new Set(level);
    level = [...units.values()]
      .filter(
        (unit) => unit.parentHandlingUnitId !== null && parents.has(unit.parentHandlingUnitId),
      )
      .map((unit) => unit.id)
      .filter((id) => !subtree.has(id));
    level.forEach((id) => subtree.add(id));
  }
  return subtree;
}

/** Each named unit's subtree, from the locked trees by parent links; no extra query. */
function movingKeysOf(trees: UnitTrees, lines: readonly UnitLine[]): MovingKey[] {
  const named = new Set(lines.map((line) => line.handlingUnitId));
  return lines.flatMap(({ handlingUnitId, toLocationId }, lineIndex) => {
    const field = `lines.${lineIndex}.handlingUnitId`;
    if (ancestorsOf(trees.units, handlingUnitId).some((id) => named.has(id))) {
      refuse(field, MOVES_WITH_ANCESTOR, handlingUnitId);
    }
    const subtree = subtreeOf(trees.units, handlingUnitId);
    const contents = trees.contents.filter((content) => subtree.has(content.handlingUnitId));
    if (contents.length === 0) {
      refuse(field, EMPTY_UNIT, handlingUnitId);
    }
    return contents.map((content) => ({ content, lineIndex, toLocationId }));
  });
}

function movingAt(moving: readonly MovingKey[], index: number): MovingKey {
  const found = moving[index];
  if (found === undefined) {
    throw new Error(`Move line ${index} has no handling unit content.`);
  }
  return found;
}

/** The key's whole on-hand, in the item's base unit, to the same dimensions at the to-place. */
function moveDraft(checks: MoveChecks, moving: MovingKey, index: number): MoveLineDraft {
  const { type, lookups, branchId, sourceDocumentType } = checks;
  const field = `lines.${moving.lineIndex}`;
  const { key, item, place } = lookups.stockKeyWithPlace({
    branchId,
    stockKeyId: moving.content.stockKeyId,
    field,
  });
  const toPlace = loadActiveToPlace({
    lookups,
    branchId,
    fromLocationId: key.locationId,
    toLocationId: moving.toLocationId,
    field,
  });
  const problem = placementProblem(type, {
    from: place,
    to: toPlace,
    status: key.status,
    sourceDocumentType,
  });
  if (problem?.problem === 'status_not_allowed') {
    refusePlacementProblem(`${field}.handlingUnitId`, { problem: problem.problem, value: key.id });
  }
  if (problem) {
    refusePlacementProblem(`${field}.toLocationId`, problem);
  }
  const baseUnit = lookups.unitCodes.get(item.baseUnitId);
  if (baseUnit === undefined) {
    throw new Error(`Item ${item.id} has base unit ${item.baseUnitId}, which has no unit code.`);
  }
  const quantity = { value: moving.content.onHand, unit: baseUnit };
  return {
    index,
    quantity,
    base: baseQuantityOf(lookups.unitCodes, { quantity, item, field }),
    fromStockKeyId: key.id,
    toDimensions: dimensionsWithLocation(key, toPlace.id),
  };
}

/** A named unit whose parent stays behind; a unit moving with an ancestor was refused. */
function unitsLeavingParents(trees: UnitTrees, lines: readonly UnitLine[]): UnitTakenOut[] {
  return lines.flatMap(({ handlingUnitId }) => {
    const parentHandlingUnitId = trees.units.get(handlingUnitId)?.parentHandlingUnitId ?? null;
    return parentHandlingUnitId === null ? [] : [{ handlingUnitId, parentHandlingUnitId }];
  });
}

/**
 * The branch check before any lock, one lock over the trees, the re-check of their parents, then
 * each named unit's content keys. More than `linesMax` keys in all is refused; no room check runs,
 * because a move adds no key to a unit.
 */
async function lockMovingKeys(
  tx: AppDatabase,
  lines: readonly UnitLine[],
  branchId: string,
): Promise<{ trees: UnitTrees; moving: MovingKey[] }> {
  await refuseUnknownOrElsewhere(tx, lines, branchId);
  const trees = await lockAndReadUnitContents(
    tx,
    lines.map((line) => line.handlingUnitId),
  );
  await refuseChangedTrees(tx, trees);
  const moving = movingKeysOf(trees, lines);
  const linesMax = inventoryCommandLimits.linesMax;
  if (moving.length > linesMax) {
    refuseWith(handlingUnitErrors.tooLarge, 'lines', `${moving.length} > ${linesMax}`);
  }
  return { trees, moving };
}

/**
 * Moves whole handling units with every unit nested in them (ADR-0028 D5, D6): the locked
 * contents, the lines, units taken off their parents, balances in stock key order, then the
 * ledger. Each result line names the unit that holds its key directly.
 */
export async function postHandlingUnitMove(
  session: CommandSession<MoveHandlingUnitsCommand>,
  context: PlacementContext,
  movementTypeKey: string,
): Promise<PostedUnitMove> {
  const { input, tx } = session;
  const { trees, moving } = await lockMovingKeys(tx, input.lines, context.branchId);
  const lookups = await loadPostingLookups(tx, context.ports, {
    stockKeyIds: moving.map(({ content }) => content.stockKeyId),
    itemIds: [],
    locationIds: input.lines.map((line) => line.toLocationId),
  });
  const source = input.sourceDocument;
  const checks = {
    type: movementTypeOf(movementTypeKey),
    lookups,
    branchId: context.branchId,
    sourceDocumentType: source?.type ?? null,
  };
  const drafts = moving.map((key, index) => moveDraft(checks, key, index));
  const prepared: PreparedMove[] = (await finishMoveLines(session, drafts)).map((move) => ({
    ...move,
    quantityField: `lines.${movingAt(moving, move.index).lineIndex}.handlingUnitId`,
  }));
  const unitsTakenOut = unitsLeavingParents(trees, input.lines);
  await setHandlingUnitParent(tx, session.stamp, {
    handlingUnitIds: unitsTakenOut.map((unit) => unit.handlingUnitId),
    parentHandlingUnitId: null,
  });
  await moveBalances(session, context.branchId, prepared);
  const stored = await storeMoveLedger(session, {
    branchId: context.branchId,
    prepared,
    fields: {
      movementType: movementTypeKey,
      commandId: input.commandId,
      businessDate: input.businessDate,
      reasonCode: null,
      note: input.note ?? null,
      dispositionId: null,
      sourceDocumentType: source?.type ?? null,
      sourceDocumentId: source?.id ?? null,
      sourceDocumentCode: source?.code ?? null,
    },
  });
  const lines = stored.lines.map((line, index) => ({
    handlingUnitId: movingAt(moving, index).content.handlingUnitId,
    ...line,
  }));
  return { result: { ...stored, commandId: input.commandId, lines }, unitsTakenOut };
}
