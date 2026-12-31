import { describe, expect, it, vi } from 'vitest';
import {
  handlingUnitErrors,
  handlingUnitPaths,
  trackingCommandPaths,
  type MoveHandlingUnitsCommand,
} from '@loomtiq/contracts';
import { httpHandlingUnitApi } from './http-handling-unit-api';
import { InventoryCommandFailure } from './http-inventory-command-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const unitId = '0199b2a0-7c31-7abc-8def-000000000002';
const otherId = '0199b2a0-7c31-7abc-8def-000000000003';
const BUSINESS_DATE = '2026-12-17';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function dataEnvelope(payload: unknown) {
  return { ['data']: payload };
}

const placeResult = {
  commandId,
  movementId: otherId,
  lineIds: [otherId],
  lines: [{ lineId: otherId, fromStockKeyId: unitId, toStockKeyId: otherId }],
};
const moveResult = {
  commandId,
  movementId: otherId,
  lineIds: [otherId],
  lines: [
    { handlingUnitId: unitId, lineId: otherId, fromStockKeyId: unitId, toStockKeyId: otherId },
  ],
};
const moveCommand: MoveHandlingUnitsCommand = {
  commandId,
  businessDate: BUSINESS_DATE,
  sourceDocument: null,
  lines: [{ handlingUnitId: unitId, toLocationId: otherId }],
};
const stockLines = [{ stockKeyId: otherId, quantity: { value: '1', unit: 'NAR' } }];

/** Each method, the contract path it must post to, and a reply its result schema accepts. */
const calls = [
  {
    path: trackingCommandPaths.trackingDimensions,
    result: {
      commandId,
      itemId: unitId,
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
      shelfLife: null,
      receiptMinimumLife: null,
      dispatchMinimumLife: null,
      lotConversion: null,
    },
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.setTrackingDimensions({
        commandId,
        itemId: unitId,
        lotTracked: false,
        expiryRequired: false,
        handlingUnitTracked: true,
      }),
  },
  {
    path: trackingCommandPaths.attributes,
    result: { commandId, attributeValueIds: [otherId] },
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.recordAttributes({
        commandId,
        target: { kind: 'handling_unit', id: unitId },
        reasonCode: 'measured',
        attributes: [{ code: 'attr_a', value: '12.5', source: 'measured' }],
      }),
  },
  {
    path: handlingUnitPaths.pack,
    result: { ...placeResult, handlingUnitId: unitId },
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.pack({
        commandId,
        businessDate: BUSINESS_DATE,
        handlingUnit: { kind: 'existing', handlingUnitId: unitId },
        lines: stockLines,
      }),
  },
  {
    path: handlingUnitPaths.unpack,
    result: placeResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.unpack({ commandId, businessDate: BUSINESS_DATE, lines: stockLines }),
  },
  {
    path: handlingUnitPaths.putAway,
    result: moveResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) => api.putAwayUnits(moveCommand),
  },
  {
    path: handlingUnitPaths.transfer,
    result: moveResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) => api.transferUnits(moveCommand),
  },
  {
    path: handlingUnitPaths.changeStatus,
    result: moveResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.changeUnitStatus({
        commandId,
        businessDate: BUSINESS_DATE,
        change: 'release',
        lines: [{ handlingUnitId: unitId }],
      }),
  },
  {
    path: handlingUnitPaths.issueToProduction,
    result: moveResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) => api.issueUnitsToProduction(moveCommand),
  },
  {
    path: handlingUnitPaths.returnFromProduction,
    result: moveResult,
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.returnUnitsFromProduction(moveCommand),
  },
  {
    path: handlingUnitPaths.nest,
    result: { commandId, handlingUnitId: unitId, parentHandlingUnitId: otherId },
    call: (api: ReturnType<typeof httpHandlingUnitApi>) =>
      api.nest({ commandId, handlingUnitId: unitId, parentHandlingUnitId: otherId }),
  },
];

describe('httpHandlingUnitApi', () => {
  it.each(calls)(
    'INV-M2-T22 TC6 posts to $path and parses the result',
    async ({ path, result, call }) => {
      const fetchImpl = vi.fn<typeof fetch>();
      fetchImpl.mockResolvedValueOnce(reply(dataEnvelope(result)));

      expect(await call(httpHandlingUnitApi(fetchImpl))).toEqual(result);
      expect(fetchImpl).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'POST' }));
    },
  );

  it('FGD-T19 TC6 posts shipped units to the ship-units path and parses the movement', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(dataEnvelope(moveResult)));

    const shipped = await httpHandlingUnitApi(fetchImpl).shipUnits({
      commandId,
      businessDate: BUSINESS_DATE,
      sourceDocument: { type: 'dispatch', id: otherId, code: 'DSP-00001' },
      lines: [{ handlingUnitId: unitId }],
    });

    expect(shipped).toEqual(moveResult);
    expect(fetchImpl).toHaveBeenCalledWith(
      handlingUnitPaths.shipUnits,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('INV-M2-T22 TC6 turns a 422 into a failure with its code and field', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply(
        {
          code: handlingUnitErrors.nestingNotAllowed.code,
          message: handlingUnitErrors.nestingNotAllowed.message,
          fields: [{ field: 'parentHandlingUnitId', message: 'type_box' }],
        },
        422,
      ),
    );

    const refused = await httpHandlingUnitApi(fetchImpl)
      .nest({ commandId, handlingUnitId: unitId, parentHandlingUnitId: otherId })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({
      code: handlingUnitErrors.nestingNotAllowed.code,
      field: 'parentHandlingUnitId',
    });
  });
});
