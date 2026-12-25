import type { WorklistRow } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import type { RequestStockKey } from '../infra/request-stock-key-repository';

type RequestLot = NonNullable<WorklistRow['lots']>[number];

/** The lots of a request's units, by code, each with its quantity and units; empty when no unit states one. */
export function lotsOf(keys: readonly RequestStockKey[]): RequestLot[] {
  const lots = new Map<string, RequestLot>();
  for (const { lotCode, handlingUnitCode, quantityValue, quantityUnit } of keys) {
    if (lotCode !== null) {
      const soFar = lots.get(lotCode);
      lots.set(lotCode, {
        code: lotCode,
        quantity: {
          value: addDecimal(soFar?.quantity.value ?? '0', quantityValue),
          unit: quantityUnit,
        },
        handlingUnitCodes: [...(soFar?.handlingUnitCodes ?? []), handlingUnitCode].sort(),
      });
    }
  }
  return [...lots.values()].sort((left, right) => (left.code < right.code ? -1 : 1));
}
