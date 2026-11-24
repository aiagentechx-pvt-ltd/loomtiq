import { indiaPack } from './india';

/** One level of a country's place hierarchy. Depth 0 is the country. */
export interface PackLevel {
  readonly key: string;
  readonly depth: number;
  readonly name: string;
  /** The place type letter, when the country has one. */
  readonly placeType: string | null;
}

/** A place and its children. The level of a place is the level one below its parent's. */
export interface PackPlace {
  readonly code: string;
  readonly name: string;
  readonly children?: readonly PackPlace[];
}

/**
 * A country's place data. The pack names the levels, and the module only reads them. Until the
 * country pack platform exists the packs are listed here.
 */
export interface CountryPack {
  readonly countryCode: string;
  readonly countryName: string;
  readonly levels: readonly PackLevel[];
  /** The places directly under the country. */
  readonly places: readonly PackPlace[];
}

const packs: ReadonlyMap<string, CountryPack> = new Map([[indiaPack.countryCode, indiaPack]]);

export function countryPack(countryCode: string): CountryPack | null {
  return packs.get(countryCode.toUpperCase()) ?? null;
}

export { standardLists, type StandardList, type StandardListValue } from './standard-lists';
