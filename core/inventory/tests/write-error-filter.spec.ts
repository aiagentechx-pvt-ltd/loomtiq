import {
  allocationErrors,
  inventoryCommandErrors,
  materialRequestErrors,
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

describe('httpWriteFailure', () => {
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
