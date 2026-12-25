import type { WorklistRow } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import type { RequestStockKey } from '../infra/request-stock-key-repository';

type RequestLot = NonNullable<WorklistRow['lots']>[number];

/** One lot of a request; its keys are all in the lot's unit, which the create command checked. */
function lotOf(code: string, keys: readonly [RequestStockKey, ...RequestStockKey[]]): RequestLot {
  const [{ quantityUnit }] = keys;
  return {
    code,
    quantity: {
      value: keys.reduce((total, { quantityValue }) => addDecimal(total, quantityValue), '0'),
      unit: quantityUnit,
    },
    handlingUnitCodes: keys.map((key) => key.handlingUnitCode).sort(),
  };
}

/** The lots of a request's units, by code; empty when no unit states one. */
export function lotsOf(keys: readonly RequestStockKey[]): RequestLot[] {
  const keysByLot = new Map<string, [RequestStockKey, ...RequestStockKey[]]>();
  for (const key of keys) {
    if (key.lotCode === null) {
      continue;
    }
    const sameLot = keysByLot.get(key.lotCode);
    if (sameLot) {
      sameLot.push(key);
    } else {
      keysByLot.set(key.lotCode, [key]);
    }
  }
  return [...keysByLot]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([code, lotKeys]) => lotOf(code, lotKeys));
}
