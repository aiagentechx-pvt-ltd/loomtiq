import { entryDecimalsErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import { PurchasingRefusal, type RefusalDetail } from './errors';
import type { EnteredUnits, EntryDecimals, PurchasingPorts, UnitRecord } from './ports';
import type { PurchasingReadCaller } from './read-support';

/** One line's quantity and the field that names it in a refusal. */
export interface QuantityToCheck {
  readonly field: string;
  readonly quantity: { readonly value: string; readonly unit: string };
}

/** A unit whose decimals are the most a quantity entered at the branch may have. */
export interface EntryLimitUnit extends UnitRecord {
  /**
   * Set when the branch's external system has no mapping for the unit: nothing is entered in it.
   * The decimals are then still the unit list's, so check this first.
   */
  readonly notMapped?: true;
}

/** The same units twice, by the code asked: a weight or an attribute follows the unit list alone. */
export interface ListedAndEntryUnits {
  readonly listedUnits: ReadonlyMap<string, UnitRecord>;
  readonly entryUnits: ReadonlyMap<string, EntryLimitUnit>;
}

/**
 * Whether one quantity breaks the unit-known, unit-mapped or decimals rule; null when it passes.
 * Callers look the unit up once and pass the record (or undefined when missing).
 */
export function quantityUnitPrecisionIssue(
  quantity: { readonly value: string; readonly unit: string },
  unit: EntryLimitUnit | undefined,
): 'unknown' | 'notMapped' | 'tooPrecise' | null {
  if (unit?.active !== true) return 'unknown';
  if (unit.notMapped) return 'notMapped';
  if (parseDecimal(quantity.value).decimalPlaces() > unit.decimals) return 'tooPrecise';
  return null;
}

/** An import preview shows only the message of a refused row, so the message names the unit. */
export const unitNotMappedMessage = (unitCode: string): string =>
  `${entryDecimalsErrors.unitNotMapped.message} (${unitCode})`;

function entryUnitOf(unit: UnitRecord, answer: EntryDecimals | undefined): EntryLimitUnit {
  if (answer === undefined) {
    throw new Error(`The entry limit of unit ${unit.code} was asked for and not answered.`);
  }
  switch (answer.kind) {
    case 'not_connected':
      return unit;
    case 'unit_not_mapped':
      return { ...unit, notMapped: true };
    case 'limit':
      return { ...unit, decimals: answer.decimals };
  }
}

/**
 * The units asked, with the most decimals a quantity entered at the branch may have. The unit list
 * and the limits are read once each, and a failed read is not caught: there is no default precision.
 */
export async function readEntryUnits(
  ports: Pick<PurchasingPorts, 'lookupUnits' | 'entryDecimals'>,
  tx: AppDatabase,
  asked: EnteredUnits,
): Promise<ListedAndEntryUnits> {
  const listedUnits = await ports.lookupUnits(tx, [...new Set(asked.unitCodes)]);
  const activeUnits = [...listedUnits].filter(([, unit]) => unit.active);
  if (activeUnits.length === 0) {
    return { listedUnits, entryUnits: listedUnits };
  }
  const limits = await ports.entryDecimals(tx, {
    ...asked,
    unitCodes: [...new Set(activeUnits.map(([, unit]) => unit.code))],
  });
  const entryUnits = new Map<string, EntryLimitUnit>(listedUnits);
  for (const [askedCode, unit] of activeUnits) {
    entryUnits.set(askedCode, entryUnitOf(unit, limits.get(unit.code)));
  }
  return { listedUnits, entryUnits };
}

/** The same read for a list or a preview, which has a caller and no command session. */
export async function readEntryUnitsForCaller(
  caller: PurchasingReadCaller,
  tx: AppDatabase,
  asked: Omit<EnteredUnits, 'scope'>,
): Promise<ListedAndEntryUnits> {
  const scope = await caller.resolver.resolve(caller.auth);
  return readEntryUnits(caller.ports, tx, { ...asked, scope });
}

/**
 * Refuses quantities in a unit that is not in the unit list or not mapped, or with more decimals
 * than their unit allows. One refusal names every field that breaks the same rule.
 */
export function assertQuantitiesFit(
  quantities: readonly (QuantityToCheck & { readonly unit: EntryLimitUnit | undefined })[],
): void {
  const unknownUnits: RefusalDetail[] = [];
  const notMapped: RefusalDetail[] = [];
  const tooPrecise: RefusalDetail[] = [];
  for (const { field, quantity, unit } of quantities) {
    const issue = quantityUnitPrecisionIssue(quantity, unit);
    if (issue === 'unknown') {
      unknownUnits.push({ field, detail: quantity.unit });
    } else if (issue === 'notMapped') {
      notMapped.push({ field, detail: quantity.unit });
    } else if (issue === 'tooPrecise' && unit !== undefined) {
      tooPrecise.push({
        field,
        detail: `${quantity.value} ${quantity.unit}, at most ${unit.decimals} decimals`,
      });
    }
  }
  if (unknownUnits.length > 0) {
    throw new PurchasingRefusal(purchasingCommandErrors.unitUnknown, unknownUnits);
  }
  if (notMapped.length > 0) {
    throw new PurchasingRefusal(entryDecimalsErrors.unitNotMapped, notMapped);
  }
  if (tooPrecise.length > 0) {
    throw new PurchasingRefusal(purchasingCommandErrors.tooManyDecimals, tooPrecise);
  }
}

/**
 * Checks weights against the unit list alone: a weight is not a stock quantity and is not sent to
 * an external system. Gives the units it read, so a caller needs no second read.
 */
export async function assertWeightDecimals(
  ports: Pick<PurchasingPorts, 'lookupUnits'>,
  tx: AppDatabase,
  weights: readonly QuantityToCheck[],
): Promise<ReadonlyMap<string, UnitRecord>> {
  const units = await ports.lookupUnits(tx, [
    ...new Set(weights.map((weight) => weight.quantity.unit)),
  ]);
  assertQuantitiesFit(
    weights.map((weight) => ({ ...weight, unit: units.get(weight.quantity.unit) })),
  );
  return units;
}

/**
 * Checks the quantities of a save's lines against the entry limit of the branch. Gives the units it
 * read, so a caller needs no second read.
 */
export async function assertEntryDecimals(
  ports: Pick<PurchasingPorts, 'lookupUnits' | 'entryDecimals'>,
  tx: AppDatabase,
  entered: Omit<EnteredUnits, 'unitCodes'> & { readonly lines: readonly QuantityToCheck[] },
): Promise<ListedAndEntryUnits> {
  const { scope, branchId, lines } = entered;
  const units = await readEntryUnits(ports, tx, {
    scope,
    branchId,
    unitCodes: lines.map((line) => line.quantity.unit),
  });
  assertQuantitiesFit(
    lines.map((line) => ({ ...line, unit: units.entryUnits.get(line.quantity.unit) })),
  );
  return units;
}
