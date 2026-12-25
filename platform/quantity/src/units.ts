/**
 * Standard units of measure (technical plan D14, ADR-0014).
 *
 * Codes are UN/ECE Recommendation 20 codes, the list e-invoicing uses, so a
 * unit can leave the system on an invoice without a mapping table. Packaging
 * units (bag, box, crate, tray, sack) use the Recommendation 21 codes with the
 * `X` prefix, as the e-invoicing code lists do.
 *
 * Each unit belongs to one dimension. Within a dimension, `factor` is the exact
 * number of base units in one of this unit (1 GRM is 0.001 KGM). A dimension
 * with no fixed factor (`pack`) converts only with an item's own factor, which
 * the tenant keeps in the reference module's unit master. Lookup fails closed:
 * an unknown code throws instead of guessing.
 *
 * Temperature is listed for readings only. It has no factor because Celsius
 * and Fahrenheit differ by an offset, not a ratio.
 */
export type UnitDimension =
  | 'mass'
  | 'count'
  | 'volume'
  | 'length'
  | 'area'
  | 'time'
  | 'pack'
  | 'ratio'
  | 'temperature'
  | 'mass_per_area'
  | 'energy'
  | 'mass_per_volume'
  | 'dynamic_viscosity'
  | 'dimensionless';

export interface UnitInfo {
  code: string;
  name: string;
  dimension: UnitDimension;
  /** Exact base units in one of this unit, or `null` when the dimension has no fixed factor. */
  factor: string | null;
  /** Decimal places a quantity in this unit may carry. Whole units such as pieces allow 0. */
  decimals: number;
}

/** Base unit of each dimension that has fixed factors. */
export const BASE_UNITS: Readonly<Partial<Record<UnitDimension, string>>> = Object.freeze({
  mass: 'KGM',
  count: 'H87',
  volume: 'LTR',
  length: 'MTR',
  area: 'MTK',
  time: 'SEC',
  ratio: 'P1',
  mass_per_area: 'GM',
  energy: 'KWH',
  mass_per_volume: 'B35',
  dynamic_viscosity: 'C24',
  dimensionless: 'C62',
});

const UNIT_ROWS: ReadonlyArray<readonly [string, string, UnitDimension, string | null, number]> = [
  // Mass
  ['KGM', 'kilogram', 'mass', '1', 6],
  ['GRM', 'gram', 'mass', '0.001', 6],
  ['MGM', 'milligram', 'mass', '0.000001', 6],
  ['TNE', 'tonne', 'mass', '1000', 6],
  ['LBR', 'pound', 'mass', '0.45359237', 6],
  ['ONZ', 'ounce', 'mass', '0.028349523125', 6],
  // Mass per area, for fabric weight
  ['GM', 'gram per square metre', 'mass_per_area', '1', 6],
  // Mass per volume, for density
  ['B35', 'kilogram per litre', 'mass_per_volume', '1', 6],
  ['GL', 'gram per litre', 'mass_per_volume', '0.001', 6],
  // Count
  ['H87', 'piece', 'count', '1', 0],
  ['NAR', 'number of articles', 'count', '1', 0],
  ['PR', 'pair', 'count', '2', 0],
  ['DZN', 'dozen', 'count', '12', 6],
  ['GRO', 'gross', 'count', '144', 6],
  ['ST', 'sheet', 'count', '1', 0],
  // No fixed factor: the item's own factor converts them
  ['SET', 'set', 'count', null, 0],
  ['RM', 'ream', 'count', null, 0],
  // Volume
  ['LTR', 'litre', 'volume', '1', 6],
  ['MLT', 'millilitre', 'volume', '0.001', 6],
  ['MTQ', 'cubic metre', 'volume', '1000', 6],
  ['FTQ', 'cubic foot', 'volume', '28.316846592', 6],
  ['GLL', 'gallon (US)', 'volume', '3.785411784', 6],
  // Length
  ['MTR', 'metre', 'length', '1', 6],
  ['CMT', 'centimetre', 'length', '0.01', 6],
  ['MMT', 'millimetre', 'length', '0.001', 6],
  ['4H', 'micrometre', 'length', '0.000001', 6],
  ['KMT', 'kilometre', 'length', '1000', 6],
  ['YRD', 'yard', 'length', '0.9144', 6],
  ['FOT', 'foot', 'length', '0.3048', 6],
  ['INH', 'inch', 'length', '0.0254', 6],
  // Area
  ['MTK', 'square metre', 'area', '1', 6],
  ['HAR', 'hectare', 'area', '10000', 6],
  ['ACR', 'acre', 'area', '4046.8564224', 6],
  ['FTK', 'square foot', 'area', '0.09290304', 6],
  // Time
  ['SEC', 'second', 'time', '1', 6],
  ['MIN', 'minute', 'time', '60', 6],
  ['HUR', 'hour', 'time', '3600', 6],
  ['DAY', 'day', 'time', '86400', 6],
  ['MON', 'month', 'time', null, 6],
  // Energy
  ['KWH', 'kilowatt hour', 'energy', '1', 6],
  // Dynamic viscosity
  ['C24', 'millipascal second', 'dynamic_viscosity', '1', 6],
  ['C7', 'centipoise', 'dynamic_viscosity', '1', 6],
  // Dimensionless: a reading on a scale, not a share, so it never converts to a percent
  ['C62', 'one', 'dimensionless', '1', 6],
  // Ratio, for readings such as moisture or yield
  ['P1', 'percent', 'ratio', '1', 6],
  // Temperature, for readings only
  ['CEL', 'degree Celsius', 'temperature', null, 6],
  // Packaging: converts only with an item's own factor
  ['XBG', 'bag', 'pack', null, 6],
  ['XBX', 'box', 'pack', null, 6],
  ['XCR', 'crate', 'pack', null, 6],
  ['XPU', 'tray', 'pack', null, 6],
  ['XSA', 'sack', 'pack', null, 6],
];

export const UNITS: Readonly<Record<string, UnitInfo>> = Object.freeze(
  Object.fromEntries(
    UNIT_ROWS.map(([code, name, dimension, factor, decimals]) => [
      code,
      Object.freeze({ code, name, dimension, factor, decimals }),
    ]),
  ),
);

export const UNIT_CODE_PATTERN = /^[A-Z0-9]{2,3}$/;

export function isKnownUnit(code: string): boolean {
  return typeof code === 'string' && Object.hasOwn(UNITS, code);
}

/** Unit metadata. Throws for a malformed or unknown code. */
export function unitInfo(code: string): UnitInfo {
  if (typeof code !== 'string' || !UNIT_CODE_PATTERN.test(code)) {
    throw new TypeError(
      `Unit must be an upper-case UN/ECE Recommendation 20 code such as KGM, received ${String(code)}.`,
    );
  }
  const info = Object.hasOwn(UNITS, code) ? UNITS[code] : undefined;
  if (!info) {
    throw new RangeError(`Unknown unit ${code}. Add it to the unit table before use.`);
  }
  return info;
}

/** Decimal places a quantity in this unit may carry. Throws for an unknown code. */
export function unitDecimals(code: string): number {
  return unitInfo(code).decimals;
}
