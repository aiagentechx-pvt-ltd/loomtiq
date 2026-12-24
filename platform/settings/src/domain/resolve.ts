import { TENANT_LEVEL, type AttributeDefinition } from './group';

export interface ValueRow {
  readonly id: string;
  readonly scopeUnitId: string;
  readonly scopeLevel: string;
  readonly value: unknown;
  readonly locked: boolean;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly version: number;
}

/** One step of the chain from the tenant down to the target: tenant first. */
export interface ChainLink {
  readonly level: string;
  readonly unitId: string;
}

export type Origin =
  | { readonly kind: 'default' }
  | {
      readonly kind: 'set';
      readonly level: string;
      readonly unitId: string;
      readonly recordId: string;
      readonly validFrom: string;
      readonly locked: boolean;
    };

export interface Resolved {
  readonly value: unknown;
  readonly origin: Origin;
  /** The level whose lock decided the value, if one did. */
  readonly lockedAt: string | null;
}

export function appliesOn(row: Pick<ValueRow, 'validFrom' | 'validTo'>, asOf: string): boolean {
  return row.validFrom <= asOf && (row.validTo === null || asOf < row.validTo);
}

/** False for a value cleared on the day it starts: the row stays as history and never applies. */
export function appliesOnSomeDay(row: Pick<ValueRow, 'validFrom' | 'validTo'>): boolean {
  return row.validTo === null || row.validTo > row.validFrom;
}

/**
 * The effective value of one attribute. Walk from the tenant down: the first locked value wins and
 * shadows everything below it. Otherwise the nearest value wins, and the default stands when none
 * is set. `rows` may hold any dates and units: only the chain's, valid on `asOf`, count.
 */
export function resolveAttribute(
  attribute: Pick<AttributeDefinition, 'default'>,
  chain: readonly ChainLink[],
  rows: readonly ValueRow[],
  asOf: string,
): Resolved {
  let chosen: ValueRow | null = null;
  let lockedAt: string | null = null;
  for (const link of chain) {
    const row = rows.find((item) => item.scopeUnitId === link.unitId && appliesOn(item, asOf));
    if (!row) {
      continue;
    }
    chosen = row;
    if (row.locked) {
      lockedAt = link.level;
      break;
    }
  }
  if (!chosen) {
    return { value: attribute.default, origin: { kind: 'default' }, lockedAt: null };
  }
  return {
    value: chosen.value,
    origin: {
      kind: 'set',
      level: chosen.scopeLevel,
      unitId: chosen.scopeUnitId,
      recordId: chosen.id,
      validFrom: chosen.validFrom,
      locked: chosen.locked,
    },
    lockedAt,
  };
}

/** The first link strictly above the target that holds a locked value on `asOf`, or null. */
export function lockAbove(
  chain: readonly ChainLink[],
  rows: readonly ValueRow[],
  asOf: string,
): ChainLink | null {
  for (const link of chain.slice(0, -1)) {
    if (
      rows.some((item) => item.scopeUnitId === link.unitId && item.locked && appliesOn(item, asOf))
    ) {
      return link;
    }
  }
  return null;
}

export function tenantLink(tenantId: string): ChainLink {
  return { level: TENANT_LEVEL, unitId: tenantId };
}
