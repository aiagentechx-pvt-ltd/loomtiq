import {
  allocationErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  handlingUnitErrors,
  inventoryCommandErrors,
  materialRequestErrors,
  placeRuleErrors,
  shelfLifeErrors,
  stockCountErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { httpWriteFailure } from '../api/write-error.filter';
import { InventoryRefusal } from '../application/line-support';

const threeCodes = [
  inventoryCommandErrors.insufficientStock,
  inventoryCommandErrors.routeNotAllowed,
  inventoryCommandErrors.reversalNotAllowed,
] as const;

const phaseCodes = [
  materialRequestErrors.requestNotOpen,
  allocationErrors.reservationNotOpen,
  allocationErrors.issueExceedsReservation,
  allocationErrors.noAllocationPolicy,
] as const;

const handlingUnitCodes = [
  ...Object.values(trackingErrors),
  ...Object.values(handlingUnitErrors),
] as const;

describe('httpWriteFailure', () => {
  it('#370 TC3 sends a taken document number as 422 with its own code and message', () => {
    const { code, message } = documentNumberErrors.numberTaken;
    const refusal = new InventoryRefusal(code, 'number', message, 'stock_count CNT-00001');
    expect(httpWriteFailure(refusal)).toMatchObject({
      status: 422,
      body: {
        code,
        message,
        fields: [{ field: 'number', message: `${message} (stock_count CNT-00001)` }],
      },
    });
  });

  it('#1293 TC2 sends a unit that is not mapped as 422 with its own code and message', () => {
    const { code, message } = entryDecimalsErrors.unitNotMapped;
    const refusal = new InventoryRefusal(code, 'lines.0.quantity', message, 'KGM');

    expect(httpWriteFailure(refusal)).toMatchObject({ status: 422, body: { code, message } });
  });

  it.each([
    { issue: '#1549', error: shelfLifeErrors.stockExpired, field: 'lines.0.stockKeyId' },
    {
      issue: '#1551',
      error: shelfLifeErrors.receiptLifeTooShort,
      field: 'lines.0.shortLifeConfirmed',
    },
  ])('$issue sends $error.code as 422 with its own message', ({ error, field }) => {
    const { code, message } = error;
    const refusal = new InventoryRefusal(code, field, message, 'L1, 2026-12-24');

    expect(httpWriteFailure(refusal)).toMatchObject({
      status: 422,
      body: {
        code,
        message,
        fields: [{ field, message: `${message} (L1, 2026-12-24)` }],
      },
    });
  });

  it.each(handlingUnitCodes)(
    'INV-M2-T22 TC5 maps InventoryRefusal $code to 422 with the contract message',
    (entry) => {
      const refusal = new InventoryRefusal(entry.code, 'handlingUnitId', entry.message, 'x');
      const mapped = httpWriteFailure(refusal);
      expect(mapped.status).toBe(422);
      expect(mapped.body.code).toBe(entry.code);
      expect(mapped.body.message).toBe(entry.message);
    },
  );

  it.each(threeCodes)(
    'INV-T30 TC2 maps InventoryRefusal $code to 422 with the contract message',
    (entry) => {
      const refusal = new InventoryRefusal(entry.code, 'lines.0.quantity', entry.message, 'x');
      const mapped = httpWriteFailure(refusal);
      expect(mapped.status).toBe(422);
      expect(mapped.body.code).toBe(entry.code);
      expect(mapped.body.message).toBe(entry.message);
      expect(mapped.body.fields).toEqual([
        { field: 'lines.0.quantity', message: `${entry.message} (x)` },
      ]);
    },
  );

  it.each(phaseCodes)('MRI-T13 TC3 maps InventoryRefusal $code to 422 by its code', (entry) => {
    const refusal = new InventoryRefusal(entry.code, 'materialRequestId', entry.message, 'x');
    const mapped = httpWriteFailure(refusal);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(entry.code);
    expect(mapped.body.message).toBe(entry.message);
  });

  it.each([
    stockCountErrors.stateNotAllowed,
    stockCountErrors.scopeOverlap,
    stockCountErrors.placeNotCountable,
    stockCountErrors.scopeEmpty,
    stockCountErrors.scopeTooLarge,
    stockCountErrors.scopeChanged,
    stockCountErrors.linesUncounted,
    stockCountErrors.lineNotOnCount,
    stockCountErrors.posterCounted,
  ])('CNT-T07 TC3 maps InventoryRefusal $code to 422 by its code', (entry) => {
    const refusal = new InventoryRefusal(entry.code, 'stockCountId', entry.message, 'CNT-00001');
    const mapped = httpWriteFailure(refusal);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(entry.code);
    expect(mapped.body.message).toBe(entry.message);
  });

  it('CNT-T02 TC5 maps InventoryRefusal stock_frozen_by_count to 422 by its code', () => {
    const entry = stockCountErrors.stockFrozen;
    const refusal = new InventoryRefusal(
      entry.code,
      'lines.0.stockKeyId',
      entry.message,
      'count CNT-00001 freezes place STO-A1',
    );
    const mapped = httpWriteFailure(refusal);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(entry.code);
    expect(mapped.body.message).toBe(entry.message);
  });

  it('#929 TC1 maps InventoryRefusal place_zone_mismatch to 422 by its code', () => {
    const entry = placeRuleErrors.zoneMismatch;
    const refusal = new InventoryRefusal(
      entry.code,
      'lines.0.toLocationId',
      entry.message,
      'quality_hold at Store/A1',
    );
    const mapped = httpWriteFailure(refusal);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(entry.code);
    expect(mapped.body.message).toBe(entry.message);
  });

  it.each([placeRuleErrors.zoneUnknown, placeRuleErrors.notAPlace])(
    '#931 TC5 maps InventoryRefusal $code to 422 by its code',
    (entry) => {
      const mapped = httpWriteFailure(
        new InventoryRefusal(entry.code, 'locationId', entry.message, 'x'),
      );
      expect(mapped.status).toBe(422);
      expect(mapped.body.code).toBe(entry.code);
      expect(mapped.body.message).toBe(entry.message);
    },
  );

  it('INV-T30 TC3 leaves a plain WriteError as WRITE-001 even when a field starts like a contract message', () => {
    const plain = new WriteError(
      WriteErrorCode.invalid,
      writeErrorMessage(WriteErrorCode.invalid),
      {
        fields: [
          {
            field: 'lines.0.quantity',
            message: `${inventoryCommandErrors.insufficientStock.message} (lookalike)`,
          },
        ],
      },
    );
    const mapped = httpWriteFailure(plain);
    expect(mapped.status).toBe(400);
    expect(mapped.body.code).toBe(WriteErrorCode.invalid);
    expect(mapped.body.message).toBe(writeErrorMessage(WriteErrorCode.invalid));
  });
});
