import { inventoryCommandLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { readStatusAndReservedByKey, type KeyStatusAndReserved } from '../infra/balance-repository';
import {
  findHandlingUnits,
  readHandlingUnitContents,
  readNestedUnits,
  type HandlingUnitContentKey,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import { onePlaceIdOf } from './read-handling-unit';
import { findLocations, type LocationRecord } from '../infra/location-repository';

/** One stock key in a unit's tree. Quantities are in the item's base unit, written as `describeStockLines` writes them. */
export interface HandlingUnitContent {
  readonly stockKeyId: string;
  readonly status: string;
  readonly onHand: string;
  readonly reserved: string;
}

/** What a handling unit is, where it sits and what its whole tree holds. */
export interface HandlingUnitFacts {
  readonly id: string;
  readonly code: string;
  readonly typeKey: string;
  readonly branchId: string;
  readonly parentId: string | null;
  /** The one place the tree sits in; null when it holds nothing. */
  readonly place: { readonly id: string; readonly code: string; readonly path: string } | null;
  /** The tree's non-zero stock keys by id. */
  readonly contents: readonly HandlingUnitContent[];
}

function childrenByParent(units: Iterable<HandlingUnitNode>): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (unit.parentHandlingUnitId !== null) {
      children.set(unit.parentHandlingUnitId, [
        ...(children.get(unit.parentHandlingUnitId) ?? []),
        unit.id,
      ]);
    }
  }
  return children;
}

/** The unit's id and the ids of every unit nested in it. */
function treeOf(unitId: string, children: ReadonlyMap<string, readonly string[]>): string[] {
  const treeIds = [unitId];
  for (const id of treeIds) {
    treeIds.push(...(children.get(id) ?? []));
  }
  return treeIds;
}

function placeOf(
  unit: HandlingUnitNode,
  treeKeys: readonly HandlingUnitContentKey[],
  places: ReadonlyMap<string, LocationRecord>,
): HandlingUnitFacts['place'] {
  const placeId = onePlaceIdOf(unit, treeKeys);
  if (placeId === null) {
    return null;
  }
  const place = places.get(placeId);
  if (place === undefined) {
    throw new Error(
      `Handling unit ${unit.code} holds stock at place ${placeId}, which was not found.`,
    );
  }
  return { id: place.id, code: place.code, path: place.path };
}

const plainQuantity = (value: string) => plainString(parseDecimal(value));

function contentsOf(
  unit: HandlingUnitNode,
  treeKeys: readonly HandlingUnitContentKey[],
  keyFacts: ReadonlyMap<string, KeyStatusAndReserved>,
): HandlingUnitContent[] {
  // A shorter list would let a caller ship a part of the unit without knowing it.
  if (treeKeys.length > inventoryCommandLimits.linesMax) {
    throw new Error(
      `Handling unit ${unit.code} holds ${treeKeys.length} stock keys, more than the ${inventoryCommandLimits.linesMax} one movement takes.`,
    );
  }
  return treeKeys
    .map(({ stockKeyId, onHand }) => {
      const facts = keyFacts.get(stockKeyId);
      if (facts === undefined) {
        throw new Error(`Stock key ${stockKeyId} holds ${onHand} but its status was not found.`);
      }
      return {
        stockKeyId,
        status: facts.status,
        onHand: plainQuantity(onHand),
        reserved: plainQuantity(facts.reserved),
      };
    })
    .sort((left, right) => left.stockKeyId.localeCompare(right.stockKeyId));
}

/**
 * Each handling unit's parent, place and the stock keys of its whole tree, read inside the
 * caller's transaction. The statement count follows the depth of the trees, never the number of
 * units or keys. An id that is not a unit of the caller's tenant is absent. A unit of a branch
 * outside the caller's scope has no place and no contents, like an empty one: compare `branchId`
 * first. A tree in two places, or with more keys than one movement takes, breaks a stock rule and throws.
 */
export async function describeHandlingUnits(
  tx: AppDatabase,
  unitIds: readonly string[],
): Promise<ReadonlyMap<string, HandlingUnitFacts>> {
  const units = await findHandlingUnits(tx, unitIds);
  const below = await readNestedUnits(tx, [...units.keys()]);
  const children = childrenByParent(new Map([...units, ...below]).values());
  const treeIdsOf = new Map(
    [...units.keys()].map((id): [string, string[]] => [id, treeOf(id, children)]),
  );
  const keys = await readHandlingUnitContents(tx, [...new Set([...treeIdsOf.values()].flat())]);
  const keyFacts = await readStatusAndReservedByKey(
    tx,
    keys.map((key) => key.stockKeyId),
  );
  const places = await findLocations(tx, [...new Set(keys.map((key) => key.locationId))]);
  return new Map(
    [...units.values()].map((unit): [string, HandlingUnitFacts] => {
      const treeIds = treeIdsOf.get(unit.id) ?? [];
      const treeKeys = keys.filter((key) => treeIds.includes(key.handlingUnitId));
      return [
        unit.id,
        {
          id: unit.id,
          code: unit.code,
          typeKey: unit.typeKey,
          branchId: unit.branchId,
          parentId: unit.parentHandlingUnitId,
          place: placeOf(unit, treeKeys, places),
          contents: contentsOf(unit, treeKeys, keyFacts),
        },
      ];
    }),
  );
}
