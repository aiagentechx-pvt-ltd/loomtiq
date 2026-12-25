import { describe, expect, it, vi } from 'vitest';
import {
  inventoryCommandErrors,
  inventoryMovementPaths,
  type AdjustCommand,
  type ChangeStatusCommand,
  type GeneralIssueCommand,
  type IssueToProductionCommand,
  type MovementResult,
  type OpeningBalanceCommand,
  type PlaceResult,
  type ProductionReportCommand,
  type ProductionResult,
  type PutAwayCommand,
  type ReceiveCommand,
  type ReceiveResult,
  type ReturnFromProductionCommand,
  type ReverseCommand,
  type ScrapCommand,
  type ShipCommand,
  type TransferCommand,
} from '@loomtiq/contracts';
import { httpInventoryCommandApi, InventoryCommandFailure } from './http-inventory-command-api';

const sampleId = '0199b2a0-7c31-7abc-8def-000000000001';

const movementResult: MovementResult = {
  commandId: sampleId,
  movementId: sampleId,
  lineIds: [sampleId],
};

const placeResult: PlaceResult = {
  ...movementResult,
  lines: [{ lineId: sampleId, fromStockKeyId: sampleId, toStockKeyId: sampleId }],
};

const receiveResult: ReceiveResult = {
  ...movementResult,
  lines: [
    {
      lineId: sampleId,
      itemId: sampleId,
      variantId: null,
      toStockKeyId: sampleId,
      status: 'available',
      statusReason: null,
    },
  ],
  shortLifeWarnings: [],
};

const productionResult: ProductionResult = {
  ...movementResult,
  consumed: [{ lineId: sampleId, fromStockKeyId: sampleId }],
  produced: [{ lineId: sampleId, itemId: sampleId, toStockKeyId: sampleId }],
};

const envelope = { commandId: sampleId, businessDate: '2026-12-03' };
const stockLine = { stockKeyId: sampleId, quantity: { value: '1', unit: 'NAR' } };
const placeLine = { ...stockLine, toLocationId: sampleId };

const receiveCommand: ReceiveCommand = {
  ...envelope,
  sourceDocument: null,
  lines: [
    {
      itemId: sampleId,
      variantId: null,
      quantity: { value: '1', unit: 'NAR' },
      toLocationId: sampleId,
    },
  ],
};
const putAwayCommand: PutAwayCommand = { ...envelope, lines: [placeLine] };
const transferCommand: TransferCommand = { ...envelope, lines: [placeLine] };
const adjustCommand: AdjustCommand = {
  ...envelope,
  reasonCode: 'count_variance',
  lines: [{ stockKeyId: sampleId, quantity: { value: '-1', unit: 'NAR' } }],
};
const changeStatusCommand: ChangeStatusCommand = {
  ...envelope,
  reasonCode: 'quality_release',
  dispositionId: null,
  lines: [
    {
      stockKeyId: sampleId,
      quantity: { value: '1', unit: 'NAR' },
      toStatus: 'available',
      toStatusReason: null,
    },
  ],
};
const issueToProductionCommand: IssueToProductionCommand = {
  ...envelope,
  sourceDocument: null,
  lines: [placeLine],
};
const returnFromProductionCommand: ReturnFromProductionCommand = {
  ...envelope,
  sourceDocument: null,
  lines: [placeLine],
};
const generalIssueCommand: GeneralIssueCommand = {
  ...envelope,
  reasonCode: 'sample',
  lines: [stockLine],
};
const shipCommand: ShipCommand = {
  ...envelope,
  sourceDocument: { type: 'dispatch', id: sampleId, code: 'DN-1' },
  lines: [stockLine],
};
const scrapCommand: ScrapCommand = {
  ...envelope,
  reasonCode: 'damaged',
  lines: [stockLine],
};
const openingBalanceCommand: OpeningBalanceCommand = {
  ...envelope,
  lines: [
    {
      itemId: sampleId,
      variantId: null,
      quantity: { value: '1', unit: 'NAR' },
      toLocationId: sampleId,
      status: 'available',
    },
  ],
};
const productionReportCommand: ProductionReportCommand = {
  ...envelope,
  sourceDocument: { type: 'job', id: sampleId, code: 'JOB-1' },
  consumed: [stockLine],
  produced: [
    {
      itemId: sampleId,
      variantId: null,
      quantity: { value: '1', unit: 'NAR' },
      toLocationId: sampleId,
      status: 'available',
      statusReason: null,
    },
  ],
};
const reverseCommand: ReverseCommand = {
  ...envelope,
  movementId: sampleId,
  reasonCode: 'correction',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function dataEnvelope(payload: unknown) {
  return { ['data']: payload };
}

describe('http inventory command api', () => {
  it('INV-T28 TC4 calls each contract path, sends the body and parses the result', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl
      .mockResolvedValueOnce(reply(dataEnvelope(receiveResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(placeResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(placeResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(placeResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(placeResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(receiveResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(productionResult)))
      .mockResolvedValueOnce(reply(dataEnvelope(movementResult)));

    const api = httpInventoryCommandApi(fetchImpl);
    expect(await api.receiveStock(receiveCommand)).toEqual(receiveResult);
    expect(await api.putAway(putAwayCommand)).toEqual(placeResult);
    expect(await api.transfer(transferCommand)).toEqual(placeResult);
    expect(await api.adjust(adjustCommand)).toEqual(movementResult);
    expect(await api.changeStatus(changeStatusCommand)).toEqual(movementResult);
    expect(await api.issueToProduction(issueToProductionCommand)).toEqual(placeResult);
    expect(await api.returnFromProduction(returnFromProductionCommand)).toEqual(placeResult);
    expect(await api.generalIssue(generalIssueCommand)).toEqual(movementResult);
    expect(await api.ship(shipCommand)).toEqual(movementResult);
    expect(await api.scrap(scrapCommand)).toEqual(movementResult);
    expect(await api.openingBalance(openingBalanceCommand)).toEqual(receiveResult);
    expect(await api.productionReport(productionReportCommand)).toEqual(productionResult);
    expect(await api.reverseMovement(reverseCommand)).toEqual(movementResult);

    const calls = fetchImpl.mock.calls;
    expect(calls.map((call) => call[0])).toEqual([
      inventoryMovementPaths.receipt,
      inventoryMovementPaths.putAway,
      inventoryMovementPaths.transfer,
      inventoryMovementPaths.adjustment,
      inventoryMovementPaths.statusChange,
      inventoryMovementPaths.issueToProduction,
      inventoryMovementPaths.returnFromProduction,
      inventoryMovementPaths.generalIssue,
      inventoryMovementPaths.ship,
      inventoryMovementPaths.scrap,
      inventoryMovementPaths.openingBalance,
      inventoryMovementPaths.productionReport,
      inventoryMovementPaths.reversal,
    ]);
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toEqual(putAwayCommand);
    expect(calls[1]?.[1]?.method).toBe('POST');
  });

  it('INV-T28 TC4 rejects a non-2xx reply and a body that fails the schema', async () => {
    const failure = {
      code: inventoryCommandErrors.insufficientStock.code,
      message: inventoryCommandErrors.insufficientStock.message,
      fields: [{ field: 'lines.0.quantity', message: 'not enough' }],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(failure, 422));
    fetchImpl.mockResolvedValueOnce(reply(dataEnvelope({ movementId: 'no' })));

    const api = httpInventoryCommandApi(fetchImpl);
    const refused = await api.transfer(transferCommand).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({
      code: inventoryCommandErrors.insufficientStock.code,
      field: 'lines.0.quantity',
    });
    await expect(api.putAway(putAwayCommand)).rejects.toThrow();
  });

  it('#967 TC1 a gateway error and an ended sign-in are not refusals', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response('<html></html>', { status: 504 }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'AUTH-007', message: 'Session ended.' }, 401));
    const api = httpInventoryCommandApi(fetchImpl);

    await expect(api.transfer(transferCommand)).rejects.toMatchObject({ outcome: 'unknown' });
    await expect(api.transfer(transferCommand)).rejects.toMatchObject({ outcome: 'notJudged' });
  });

  it('#967 TC3 a general refusal carries the sentence of its first field', async () => {
    const field = { field: 'branch', message: 'The branch is outside your scope.' };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        reply({ code: 'WRITE-001', message: 'The request is not valid.', fields: [field] }, 400),
      );

    await expect(
      httpInventoryCommandApi(fetchImpl).transfer(transferCommand),
    ).rejects.toMatchObject({ outcome: 'refused', field: 'branch', message: field.message });
  });
});
