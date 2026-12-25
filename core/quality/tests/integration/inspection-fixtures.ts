import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { insertInspectionRequest } from '../../infra/request-repository';
import { insertRequestStockKeys } from '../../infra/request-stock-key-repository';
import { inspection, inspectionUnit } from '../../infra/schema';
import { branchOf, itemId, stampFor } from './request-fixtures';

export const UNIT = 'unit_a';
export const STOCK_KEY = 'key-1';
export const PARAMS = '{"limit":"40"}';

export interface SeededUnit {
  readonly branchId: string;
  readonly requestId: string;
  readonly inspectionId: string;
  readonly unitId: string;
}

/** A request with one stock key, its inspection and one unit, owned by the tenant's first branch. */
export async function seedUnit(
  tx: AppDatabase,
  tenant: SeededTenant,
  number: string,
): Promise<SeededUnit> {
  const stamp = stampFor(tenant);
  const branchId = branchOf(tenant, 0).id;
  const requestId = uuidv7();
  await insertInspectionRequest(tx, stamp, {
    id: requestId,
    branchId,
    number,
    kind: 'incoming',
    source: 'manual',
    itemId,
    lotCode: 'LOT',
    lotValue: '1',
    lotUnit: UNIT,
    priority: 'normal',
    state: 'ready',
  });
  await insertRequestStockKeys(tx, stamp, {
    requestId,
    branchId,
    keys: [
      {
        stockKeyId: STOCK_KEY,
        handlingUnitCode: 'HU-1',
        quantityValue: '1',
        quantityUnit: UNIT,
        lotCode: null,
      },
    ],
  });
  const [run] = await tx
    .insert(inspection)
    .values({
      ...stampInsert(stamp),
      branchId,
      requestId,
      standardCode: 'std_a',
      standardVersion: 1,
      packVersion: '1.0.0',
      methodKey: 'method_a',
      methodVersion: 1,
      minimumUnits: 1,
      paramsSnapshot: PARAMS,
      state: 'open',
      startedByName: 'Inspector A',
    })
    .returning({ id: inspection.id });
  if (!run) {
    throw new Error('the inspection was not stored');
  }
  const [unit] = await tx
    .insert(inspectionUnit)
    .values({
      ...stampInsert(stamp),
      branchId,
      inspectionId: run.id,
      requestId,
      stockKeyId: STOCK_KEY,
      label: 'HU-1',
      quantityValue: '1',
      quantityUnit: UNIT,
      position: 1,
      state: 'open',
    })
    .returning({ id: inspectionUnit.id });
  if (!unit) {
    throw new Error('the unit was not stored');
  }
  return { branchId, requestId, inspectionId: run.id, unitId: unit.id };
}
