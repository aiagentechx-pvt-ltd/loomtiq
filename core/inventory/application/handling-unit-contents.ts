import { handlingUnitErrors, inventoryCommandLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { WriteStamp } from '@loomtiq/write';
import type { HandlingUnitType } from '../domain/tracking-pack';
import {
  lockHandlingUnits,
  readHandlingUnitContents,
  type HandlingUnitContentKey,
} from '../infra/handling-unit-repository';
import {
  finishInboundLines,
  type InboundLineDraft,
  type PreparedInboundLine,
} from './create-stock';
import { lineUnitOf, type LineUnit } from './inbound-handling-units';
import { refuseWith } from './line-support';

/** An inbound line's target, before or after its key is interned. */
interface InboundTarget {
  readonly toDimensions: { readonly locationId: string };
}

/** The units the lines put stock into, and each unit's content keys. */
interface UnitContents {
  readonly units: readonly LineUnit[];
  readonly contents: readonly HandlingUnitContentKey[];
}

/**
 * Locks the units and reads their content keys before any balance, checks their place,
 * interns every key, then refuses a unit that would be full.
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
  const contents = await lockAndReadUnitContents(session.tx, units);
  refuseUnitsAtAnotherPlace(drafts, { units, contents });
  const prepared = await finishInboundLines(session, drafts);
  refuseFullUnits(prepared, { units, contents, handlingUnitTypes });
  return prepared;
}

/** Locks the units this posting adds to, in id order, and reads their content keys once. */
async function lockAndReadUnitContents(
  tx: AppDatabase,
  units: readonly LineUnit[],
): Promise<readonly HandlingUnitContentKey[]> {
  const unitIds = [...new Set(units.flatMap((unit) => (unit === null ? [] : [unit.id])))];
  await lockHandlingUnits(tx, unitIds);
  return readHandlingUnitContents(tx, unitIds);
}

/**
 * A unit holding stock at another place, or two lines putting it in two places, is refused;
 * an empty unit has no place. The contents were read under row-level security, and they hold
 * all of a unit's stock because a unit of another branch was already refused: the caller has
 * the unit's branch in scope.
 */
function refuseUnitsAtAnotherPlace(
  drafts: readonly InboundTarget[],
  unitContents: UnitContents,
): void {
  const placeOfUnit = new Map<string, string>();
  for (const key of unitContents.contents) {
    placeOfUnit.set(key.handlingUnitId, key.locationId);
  }
  for (const [index, { toDimensions }] of drafts.entries()) {
    const unit = lineUnitOf(unitContents.units, index);
    if (unit === null) {
      continue;
    }
    const toLocationId = toDimensions.locationId;
    const place = placeOfUnit.get(unit.id) ?? toLocationId;
    if (place !== toLocationId) {
      refuseWith(handlingUnitErrors.notHere, `lines.${index}.handlingUnit.code`, unit.code);
    }
    placeOfUnit.set(unit.id, place);
  }
}

/**
 * After keys are interned, before the ledger: distinct non-zero keys directly in each
 * unit plus the new ones may not pass the type's `maxContentKeys` or `linesMax`.
 */
function refuseFullUnits(
  prepared: readonly (InboundTarget & { readonly toStockKeyId: string })[],
  unitContents: UnitContents & { readonly handlingUnitTypes: readonly HandlingUnitType[] },
): void {
  const keysOfUnit = new Map<string, Set<string>>();
  for (const key of unitContents.contents) {
    const keys = keysOfUnit.get(key.handlingUnitId) ?? new Set<string>();
    keysOfUnit.set(key.handlingUnitId, keys.add(key.stockKeyId));
  }
  for (const [index, { toStockKeyId }] of prepared.entries()) {
    const unit = lineUnitOf(unitContents.units, index);
    if (unit === null) {
      continue;
    }
    const keys = (keysOfUnit.get(unit.id) ?? new Set<string>()).add(toStockKeyId);
    keysOfUnit.set(unit.id, keys);
    const limit = Math.min(
      contentKeyLimit(unitContents.handlingUnitTypes, unit.typeKey),
      inventoryCommandLimits.linesMax,
    );
    if (keys.size > limit) {
      refuseWith(handlingUnitErrors.full, `lines.${index}.handlingUnit`, `${keys.size} > ${limit}`);
    }
  }
}

function contentKeyLimit(types: readonly HandlingUnitType[], typeKey: string): number {
  const type = types.find((candidate) => candidate.key === typeKey);
  if (type === undefined) {
    throw new Error(`Handling unit type ${typeKey} passed checks but is not in the pack types.`);
  }
  return type.maxContentKeys;
}
