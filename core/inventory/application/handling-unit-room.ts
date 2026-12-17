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

/**
 * Places the units, interns every key, then checks room; the units are locked before any balance.
 * Use it in place of `finishInboundLines` on a posting whose lines may name a unit.
 */
export async function finishInboundUnitLines(
  session: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
  drafts: readonly InboundLineDraft[],
  room: { readonly units: readonly LineUnit[]; readonly types: readonly HandlingUnitType[] },
): Promise<PreparedInboundLine[]> {
  const contents = await placeInboundUnits(session.tx, drafts, room.units);
  const prepared = await finishInboundLines(session, drafts);
  refuseOverfilledUnits(prepared, { ...room, contents });
  return prepared;
}

/**
 * Locks the units this posting adds to (before any balance) and reads their contents once.
 * A unit holding stock at another place, or two lines putting it in two places, is refused.
 * An empty unit has no place.
 */
async function placeInboundUnits(
  tx: AppDatabase,
  drafts: readonly InboundTarget[],
  units: readonly LineUnit[],
): Promise<readonly HandlingUnitContentKey[]> {
  const unitIds = [...new Set(units.flatMap((unit) => (unit === null ? [] : [unit.id])))];
  unitIds.sort();
  await lockHandlingUnits(tx, unitIds);
  const contents = await readHandlingUnitContents(tx, unitIds);
  const placeOfUnit = new Map<string, string>();
  for (const key of contents) {
    placeOfUnit.set(key.handlingUnitId, key.locationId);
  }
  for (const [index, { toDimensions }] of drafts.entries()) {
    const unit = lineUnitOf(units, index);
    const toLocationId = toDimensions.locationId;
    if (unit === null) {
      continue;
    }
    const place = placeOfUnit.get(unit.id) ?? toLocationId;
    if (place !== toLocationId) {
      refuseWith(handlingUnitErrors.notHere, `lines.${index}.handlingUnit.code`, unit.code);
    }
    placeOfUnit.set(unit.id, place);
  }
  return contents;
}

/**
 * After keys are interned, before the ledger: distinct non-zero keys directly in each
 * unit plus the new ones may not pass the type's `maxContentKeys` or `linesMax`.
 */
function refuseOverfilledUnits(
  prepared: readonly (InboundTarget & { readonly toStockKeyId: string })[],
  room: {
    readonly units: readonly LineUnit[];
    readonly contents: readonly HandlingUnitContentKey[];
    readonly types: readonly HandlingUnitType[];
  },
): void {
  const keysOfUnit = new Map<string, Set<string>>();
  for (const key of room.contents) {
    const keys = keysOfUnit.get(key.handlingUnitId) ?? new Set<string>();
    keysOfUnit.set(key.handlingUnitId, keys.add(key.stockKeyId));
  }
  for (const [index, { toStockKeyId }] of prepared.entries()) {
    const unit = lineUnitOf(room.units, index);
    if (unit === null) {
      continue;
    }
    const keys = (keysOfUnit.get(unit.id) ?? new Set<string>()).add(toStockKeyId);
    keysOfUnit.set(unit.id, keys);
    const limit = Math.min(
      contentKeyLimit(room.types, unit.typeKey),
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
