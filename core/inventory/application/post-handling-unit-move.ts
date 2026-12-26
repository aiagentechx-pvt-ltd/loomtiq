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
  setHandlingUnitParent,
  type HandlingUnitContentKey,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import {
  lockAndReadUnitContents,
  refuseChangedTrees,
  refuseUnitsUnknownOrElsewhere,
  type UnitTrees,
} from './handling-unit-contents';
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
import { refuseZoneMismatches } from './place-rules';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { refuseExpiredIntoProduction, type RefusalName } from './refuse-expired-stock';

const UNIT_NOT_FOUND = 'The handling unit was not found.';
export const UNITS_CHANGED = 'The handling units changed while this move waited. Try again.';
const MOVES_WITH_ANCESTOR = 'It already moves with the unit it sits in.';
const EMPTY_UNIT = 'An empty unit has no place.';

type UnitLine = MoveHandlingUnitsCommand['lines'][number];

/** Any command line that names a whole unit; a move also names where it goes. */
export interface UnitNamedByLine {
  readonly handlingUnitId: string;
}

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
export interface MovingKey<Line extends UnitNamedByLine = UnitLine> {
  readonly content: HandlingUnitContentKey;
  readonly lineIndex: number;
  readonly line: Line;
}

interface MoveChecks {
  readonly type: MovementType;
  readonly lookups: PostingLookups;
  readonly branchId: string;
  readonly sourceDocumentType: string | null;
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
function movingKeysOf<Line extends UnitNamedByLine>(
  trees: UnitTrees,
  lines: readonly Line[],
): MovingKey<Line>[] {
  const named = new Set(lines.map((line) => line.handlingUnitId));
  return lines.flatMap((line, lineIndex) => {
    const { handlingUnitId } = line;
    const field = `lines.${lineIndex}.handlingUnitId`;
    if (ancestorsOf(trees.units, handlingUnitId).some((id) => named.has(id))) {
      refuse(field, MOVES_WITH_ANCESTOR, handlingUnitId);
    }
    const subtree = subtreeOf(trees.units, handlingUnitId);
    const contents = trees.contents.filter((content) => subtree.has(content.handlingUnitId));
    if (contents.length === 0) {
      refuse(field, EMPTY_UNIT, handlingUnitId);
    }
    return contents.map((content) => ({ content, lineIndex, line }));
  });
}

export function movingAt<Line extends UnitNamedByLine>(
  moving: readonly MovingKey<Line>[],
  index: number,
): MovingKey<Line> {
  const found = moving[index];
  if (found === undefined) {
    throw new Error(`Move line ${index} has no handling unit content.`);
  }
  return found;
}

/** The whole on-hand of a content key as a line's quantity, in the item's base unit. */
export function wholeOnHandOf(
  lookups: PostingLookups,
  item: ReturnType<PostingLookups['stockKeyWithPlace']>['item'],
  { onHand, field }: { readonly onHand: string; readonly field: string },
): Pick<MoveLineDraft, 'quantity' | 'base'> {
  const baseUnit = lookups.unitCodes.get(item.baseUnitId);
  if (baseUnit === undefined) {
    throw new Error(`Item ${item.id} has base unit ${item.baseUnitId}, which has no unit code.`);
  }
  const quantity = { value: onHand, unit: baseUnit };
  return { quantity, base: baseQuantityOf(lookups.unitCodes, { quantity, item, field }) };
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
    toLocationId: moving.line.toLocationId,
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
  return {
    index,
    ...wholeOnHandOf(lookups, item, { onHand: moving.content.onHand, field }),
    fromStockKeyId: key.id,
    toDimensions: dimensionsWithLocation(key, toPlace.id),
  };
}

/** The field of the command line whose unit carries the draft's key. */
function toPlaceFieldOf(moving: readonly MovingKey[], draft: MoveLineDraft): string {
  return `lines.${movingAt(moving, draft.index).lineIndex}.toLocationId`;
}

/** How a refusal names the content key at `index`: by the unit its command line names. */
export function namedUnitOf<Line extends UnitNamedByLine>(
  trees: UnitTrees,
  moving: readonly MovingKey<Line>[],
  index: number,
): Required<RefusalName> {
  const { line, lineIndex } = movingAt(moving, index);
  const unitCode = trees.units.get(line.handlingUnitId)?.code ?? line.handlingUnitId;
  return { field: `lines.${lineIndex}.handlingUnitId`, unitCode };
}

function draftsNamedByUnit(
  trees: UnitTrees,
  moving: readonly MovingKey[],
  drafts: readonly MoveLineDraft[],
) {
  return drafts.map((draft) => ({ ...namedUnitOf(trees, moving, draft.index), draft }));
}

/** A named unit whose parent stays behind; a unit moving with an ancestor was refused. */
export function unitsLeavingParents(
  trees: UnitTrees,
  lines: readonly UnitNamedByLine[],
): UnitTakenOut[] {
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
export async function lockMovingKeys<Line extends UnitNamedByLine>(
  tx: AppDatabase,
  lines: readonly Line[],
  branchId: string,
): Promise<{ trees: UnitTrees; moving: MovingKey<Line>[] }> {
  await refuseUnitsUnknownOrElsewhere(
    tx,
    lines.map((line, index) => ({
      handlingUnitId: line.handlingUnitId,
      field: `lines.${index}.handlingUnitId`,
      notFoundMessage: UNIT_NOT_FOUND,
    })),
    branchId,
  );
  const trees = await lockAndReadUnitContents(
    tx,
    lines.map((line) => line.handlingUnitId),
  );
  await refuseChangedTrees(tx, trees, { field: 'lines', message: UNITS_CHANGED });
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
  const namedDrafts = draftsNamedByUnit(trees, moving, drafts);
  await refuseExpiredIntoProduction(session, context, { lookups, drafts: namedDrafts });
  await refuseZoneMismatches(tx, {
    branchId: context.branchId,
    ports: context.ports,
    movementTypeKey,
    lookups,
    drafts: drafts.map((draft) => ({ field: toPlaceFieldOf(moving, draft), draft })),
  });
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
