import type { ProductionReportCommand } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { producedStatusReason } from '../domain/receipt-status';
import type { StockKeyDimensions } from '../domain/stock-key';
import { findHandlingUnitsByCode, type HandlingUnitNode } from '../infra/handling-unit-repository';
import { findItemCopies, findItemVariantCopies } from '../infra/item-copy-repository';
import { findLocations } from '../infra/location-repository';
import { findLotsByItemAndCode, type StoredLot } from '../infra/lot-repository';
import { inboundOwnDimensions } from './create-stock';

type ProducedLine = ProductionReportCommand['produced'][number];

/** What of some produced lines can be locked before their report is posted. */
export interface StoredOutput {
  /** The stored units the lines go into, and the stored parents of the units they make. */
  readonly handlingUnitIds: readonly string[];
  /** The key each line takes from, at the production output place. */
  readonly fromKeys: readonly StockKeyDimensions[];
  /** The key each line adds to. */
  readonly toKeys: readonly StockKeyDimensions[];
}

/** Null when the line names no lot; undefined when its lot is not stored yet. */
function lotIdOfLine(line: ProducedLine, lots: readonly StoredLot[]): string | null | undefined {
  const { lot } = line;
  return lot === undefined
    ? null
    : lots.find((stored) => stored.itemId === line.itemId && stored.code === lot.code)?.id;
}

/** Null when the line names no handling unit; undefined when its unit is not stored yet. */
function unitIdOfLine(
  line: ProducedLine,
  units: readonly HandlingUnitNode[],
): string | null | undefined {
  const { handlingUnit } = line;
  return handlingUnit === undefined
    ? null
    : units.find((stored) => stored.code === handlingUnit.code)?.id;
}

/**
 * The lines whose item, variant and place are stored, at a place of the branch. The report refuses
 * the others itself, and a key cannot be made for them.
 */
async function linesWithStoredNames(
  tx: AppDatabase,
  branchId: string,
  produced: readonly ProducedLine[],
): Promise<ProducedLine[]> {
  const items = await findItemCopies(
    tx,
    produced.map((line) => line.itemId),
  );
  const variants = await findItemVariantCopies(
    tx,
    produced.flatMap((line) => line.variantId ?? []),
  );
  const places = await findLocations(
    tx,
    produced.map((line) => line.toLocationId),
  );
  return produced.filter(
    ({ itemId, variantId, toLocationId }) =>
      items.has(itemId) &&
      (variantId === null || variants.get(variantId)?.itemId === itemId) &&
      places.get(toLocationId)?.branchId === branchId,
  );
}

/**
 * Reads what produced lines name and is stored already; it makes nothing. A line whose lot or unit
 * is still to be made has no key here: its report makes the lot, the unit and the key.
 */
export async function readStoredOutput(
  tx: AppDatabase,
  place: { readonly branchId: string; readonly outputLocationId: string },
  produced: readonly ProducedLine[],
): Promise<StoredOutput> {
  const { branchId, outputLocationId } = place;
  const lines = await linesWithStoredNames(tx, branchId, produced);
  const lots = await findLotsByItemAndCode(
    tx,
    lines.flatMap(({ itemId, lot }) => (lot === undefined ? [] : [{ itemId, code: lot.code }])),
  );
  const unitCodes = lines.flatMap(({ handlingUnit: unit }) =>
    unit === undefined ? [] : [unit.code, ...(unit.parent === null ? [] : [unit.parent.code])],
  );
  const units = (await findHandlingUnitsByCode(tx, unitCodes)).filter(
    (unit) => unit.branchId === branchId,
  );
  const keys = lines.flatMap((line) => {
    const lotId = lotIdOfLine(line, lots);
    const handlingUnitId = unitIdOfLine(line, units);
    if (lotId === undefined || handlingUnitId === undefined) {
      return [];
    }
    const dimensions = inboundOwnDimensions({
      branchId,
      itemId: line.itemId,
      variantId: line.variantId,
      lotId,
      handlingUnitId,
      status: line.status,
      statusReason: producedStatusReason(line),
    });
    return [{ dimensions, toLocationId: line.toLocationId }];
  });
  return {
    handlingUnitIds: units.map((unit) => unit.id),
    fromKeys: keys.map(({ dimensions }) => ({ ...dimensions, locationId: outputLocationId })),
    toKeys: keys.map(({ dimensions, toLocationId }) => ({
      ...dimensions,
      locationId: toLocationId,
    })),
  };
}
