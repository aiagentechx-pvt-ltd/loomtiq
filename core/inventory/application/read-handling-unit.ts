import { handlingUnitViewSchema, type HandlingUnitView } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { z } from 'zod';
import { currentAttributesOfHandlingUnits } from '../infra/attribute-queries';
import {
  readHandlingUnitContents,
  readNestedUnits,
  readUnitsAndParents,
  type HandlingUnitContentKey,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import { findLocation } from '../infra/location-repository';
import { readInScope, type InventoryReadPorts, type InventoryReader } from './read-deps';
import { linesForIds } from './read-stock';

function unitRef(node: HandlingUnitNode) {
  return { id: node.id, code: node.code, typeKey: node.typeKey };
}

function byCode(left: HandlingUnitNode, right: HandlingUnitNode): number {
  if (left.code < right.code) {
    return -1;
  }
  return left.code > right.code ? 1 : 0;
}

function parentOf(unit: HandlingUnitNode, above: ReadonlyMap<string, HandlingUnitNode>) {
  if (unit.parentHandlingUnitId === null) {
    return null;
  }
  const parent = above.get(unit.parentHandlingUnitId);
  if (parent === undefined) {
    throw new Error(
      `Handling unit ${unit.code} sits in ${unit.parentHandlingUnitId}, which was not found.`,
    );
  }
  return unitRef(parent);
}

/** The id of the one place a unit's tree sits at, or null when it holds nothing. */
export function onePlaceIdOf(
  unit: HandlingUnitNode,
  treeKeys: readonly HandlingUnitContentKey[],
): string | null {
  const placeIds = [...new Set(treeKeys.map((key) => key.locationId))];
  const [placeId, ...otherPlaceIds] = placeIds;
  if (otherPlaceIds.length > 0) {
    throw new Error(
      `Handling unit ${unit.code} holds stock at ${placeIds.length} places (${placeIds.join(', ')}), but a unit sits in one place.`,
    );
  }
  return placeId ?? null;
}

/** The one place the unit and everything nested in it sit at, or null when they hold nothing. */
async function placeOfTree(
  tx: AppDatabase,
  unit: HandlingUnitNode,
  treeKeys: readonly HandlingUnitContentKey[],
) {
  const placeId = onePlaceIdOf(unit, treeKeys);
  if (placeId === null) {
    return null;
  }
  const place = await findLocation(tx, placeId);
  if (place === null) {
    throw new Error(
      `Handling unit ${unit.code} holds stock at place ${placeId}, which was not found.`,
    );
  }
  return { id: place.id, code: place.code, path: place.path };
}

/**
 * One handling unit with its parent, the units nested directly in it, the stock it holds itself,
 * the stock nested units hold at any depth, its current attributes and its place. Null when the id
 * is not a unit in the caller's scope. The statement count follows the depth of the tree, never the
 * number of stock lines.
 */
export async function readHandlingUnit(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  handlingUnitId: string,
): Promise<HandlingUnitView | null> {
  // Not an id: no such unit (Postgres would refuse the value with a 500).
  if (!z.uuid().safeParse(handlingUnitId).success) {
    return null;
  }
  const { rules } = ports.stockStates();
  // handling_unit is tenant-scoped in the database (commands must see other branches' units to
  // refuse them), so the branch is checked here: another branch's unit reads null.
  const { branchIds } = await reader.resolver.resolve(reader.auth);
  return readInScope(reader, async (tx) => {
    const above = await readUnitsAndParents(tx, [handlingUnitId]);
    const unit = above.get(handlingUnitId);
    if (unit === undefined || !branchIds.includes(unit.branchId)) {
      return null;
    }
    const below = await readNestedUnits(tx, [handlingUnitId]);
    const treeKeys = await readHandlingUnitContents(tx, [handlingUnitId, ...below.keys()]);
    const treeKeyIds = treeKeys.map((key) => key.stockKeyId).sort();
    const treeLines = await linesForIds({ tx, ports, stockKeyIds: treeKeyIds, rules });
    const attributes = await currentAttributesOfHandlingUnits(tx, [handlingUnitId]);
    return handlingUnitViewSchema.parse({
      ...unitRef(unit),
      parent: parentOf(unit, above),
      location: await placeOfTree(tx, unit, treeKeys),
      attributes: attributes.get(handlingUnitId) ?? [],
      children: [...below.values()]
        .filter((node) => node.parentHandlingUnitId === handlingUnitId)
        .sort(byCode)
        .map(unitRef),
      contents: treeLines.filter((line) => line.handlingUnit?.id === handlingUnitId),
      nestedContents: treeLines.filter((line) => line.handlingUnit?.id !== handlingUnitId),
    });
  });
}
