import { shelfLifeErrors } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import { lifeProblemOf } from '../domain/dispatch-life';
import type { StoredDispatchLine } from '../infra/dispatch-repository';
import type { CheckedLine } from './dispatch-lines';
import type { ShippingPorts, StockLifeFacts } from './ports';
import { DISPATCH_FIELD, refuseWith } from './refusal';

const REFUSAL_OF = {
  expired: shelfLifeErrors.stockExpired,
  life_too_short: shelfLifeErrors.dispatchLifeTooShort,
} as const;

/** A stock key that is to leave, with the field and the words a refusal of it uses. */
export interface LeavingKey {
  readonly stockKeyId: string;
  readonly field: string;
  readonly shownAs: string;
}

/** The loose keys, and every key in a named unit's tree under the unit's own line. */
export function leavingKeysOfLines(checked: readonly CheckedLine[]): LeavingKey[] {
  return checked.flatMap((line) => {
    if (line.kind === 'stock') {
      const { stockKeyId, item } = line.found;
      return [{ stockKeyId, field: `lines.${line.index}.stockKeyId`, shownAs: item.code }];
    }
    const field = `lines.${line.index}.handlingUnitId`;
    return line.contents.map(({ stockKeyId, item }) => ({
      stockKeyId,
      field,
      shownAs: `${line.unit.code}: ${item.code}`,
    }));
  });
}

/** The keys of a stored dispatch. The gate sees one dispatch, not its lines. */
export function leavingKeysOfDispatch(
  number: string,
  lines: readonly Pick<StoredDispatchLine, 'stockKeyId' | 'namedUnitCode'>[],
): LeavingKey[] {
  return lines.map(({ stockKeyId, namedUnitCode }) => ({
    stockKeyId,
    field: DISPATCH_FIELD,
    shownAs: namedUnitCode === null ? number : `${number}: unit ${namedUnitCode}`,
  }));
}

function lifeOf(lives: ReadonlyMap<string, StockLifeFacts>, stockKeyId: string): StockLifeFacts {
  const life = lives.get(stockKeyId);
  if (life === undefined) {
    throw new Error(`The life of stock key ${stockKeyId} was asked for and not answered.`);
  }
  return life;
}

/** Refuses the first key whose lot has expired by `day`, or has less life left then than it needs. */
export async function assertLifeLeft(
  { tx, stamp }: Pick<CommandSession<unknown>, 'tx' | 'stamp'>,
  options: { readonly branchId: string; readonly ports: ShippingPorts; readonly day: string },
  keys: readonly LeavingKey[],
): Promise<void> {
  const { branchId, ports, day } = options;
  const lives = await ports.describeStockLife(
    tx,
    keys.map(({ stockKeyId }) => stockKeyId),
  );
  const leaving = keys.map((key) => ({ ...key, ...lifeOf(lives, key.stockKeyId) }));
  if (leaving.every(({ expiryDate }) => expiryDate === null)) {
    return;
  }
  const { tenantId, at } = stamp;
  const tenantMinimum = await ports.dispatchMinimumLife(tx, { tenantId, branchId, at });
  for (const { field, shownAs, lotCode, expiryDate, dispatchMinimumLife } of leaving) {
    const lot = { expiryDate, itemMinimum: dispatchMinimumLife };
    const problem = lifeProblemOf(lot, { day, tenantMinimum });
    if (problem !== null) {
      // The screens read the lot and date back out of this text: change `ui/life-refusal-words.ts` with it.
      refuseWith(REFUSAL_OF[problem], field, `${shownAs}, lot ${lotCode}, ${expiryDate}`);
    }
  }
}
